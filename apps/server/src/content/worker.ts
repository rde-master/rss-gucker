import { and, asc, eq, isNull, lt, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/client.js';
import { entries, feeds, users } from '../db/schema.js';
import { recordEvent } from '../events/record.js';
import { decodeBody } from '../feeds/parse.js';
import { parseHtmlDocument } from '../feeds/sanitize.js';
import type { ImageStore } from '../images/store.js';
import type { HttpClient } from '../net/http-client.js';
import { htmlToMarkdown, htmlToPlainText } from './convert.js';
import { extractArticle } from './fulltext.js';

const IDLE_MS = 5_000;
const BATCH = 12;
const ICON_REFRESH_MS = 7 * 86_400_000;

interface PendingEntry {
  id: number;
  userId: number;
  feedId?: number;
  link: string | null;
  summaryHtml: string | null;
  imageUrl: string | null;
}

/**
 * Verarbeitet neue Einträge im Hintergrund: Volltext laden (Rückfall auf den
 * Anriss), Markdown und Text erzeugen, Bild zwischenspeichern. Holt außerdem
 * Feed-Icons. Alle Abrufe laufen über den abgesicherten HTTP-Client.
 */
export class ContentWorker {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private stopped = true;

  constructor(
    private readonly db: Db,
    private readonly http: HttpClient,
    private readonly images: ImageStore,
    private readonly log: FastifyBaseLogger,
    private readonly concurrency = 2,
  ) {}

  start(): void {
    this.stopped = false;
    const loop = () => {
      if (this.stopped) return;
      this.running = this.runOnce()
        .then((worked) => {
          if (!this.stopped) this.timer = setTimeout(loop, worked > 0 ? 0 : IDLE_MS);
        })
        .catch((error: unknown) => {
          this.log.error({ err: error }, 'Inhalts-Worker fehlgeschlagen');
          if (!this.stopped) this.timer = setTimeout(loop, IDLE_MS);
        });
    };
    loop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  /** Ein Durchlauf: ein Stapel Einträge und einige Feed-Icons. Liefert die Zahl der Arbeiten. */
  async runOnce(): Promise<number> {
    return (await this.processEntries()) + (await this.processIcons());
  }

  pendingEntries(limit = BATCH): PendingEntry[] {
    return this.db
      .select({
        id: entries.id,
        userId: entries.userId,
        feedId: entries.feedId,
        link: entries.link,
        summaryHtml: entries.summaryHtml,
        imageUrl: entries.imageUrl,
      })
      .from(entries)
      .innerJoin(users, eq(users.id, entries.userId))
      .where(and(eq(entries.fulltextStatus, 'pending'), eq(users.disabled, false)))
      .orderBy(asc(entries.id))
      .limit(limit)
      .all();
  }

  async processEntries(limit = BATCH): Promise<number> {
    const queue = this.pendingEntries(limit);
    const total = queue.length;
    const worker = async () => {
      for (let entry = queue.shift(); entry; entry = queue.shift()) {
        try {
          await this.processEntry(entry);
        } catch (error) {
          this.log.warn(
            { err: error, entryId: entry.id },
            'Eintrag konnte nicht verarbeitet werden',
          );
          this.db
            .update(entries)
            .set({ fulltextStatus: 'fallback' })
            .where(eq(entries.id, entry.id))
            .run();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, total) }, worker));
    return total;
  }

  private async loadArticle(link: string) {
    try {
      const res = await this.http.get(link, {
        headers: { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5' },
      });
      const type = res.headers.get('content-type') ?? '';
      if (res.status < 200 || res.status >= 300 || !/html/i.test(type)) return null;
      return extractArticle(decodeBody(res.body, type), res.url);
    } catch {
      return null;
    }
  }

  async processEntry(entry: PendingEntry): Promise<void> {
    // Eintrag könnte inzwischen gelöscht worden sein.
    const article = entry.link ? await this.loadArticle(entry.link) : null;
    const full = article?.html;
    const html = full ?? entry.summaryHtml;
    const status = !entry.link ? 'none' : full ? 'done' : 'fallback';

    let imageId: number | null = null;
    let imageUrl = entry.imageUrl;
    const candidate = entry.imageUrl ?? article?.ogImage ?? null;
    if (candidate) {
      try {
        const stored = await this.images.fetch(entry.userId, 'entry', candidate);
        imageId = stored.id;
        imageUrl = candidate;
      } catch (error) {
        this.log.debug({ err: error, entryId: entry.id }, 'Bild nicht übernommen');
      }
    }

    this.db
      .update(entries)
      .set({
        contentHtml: html,
        contentMarkdown: html ? htmlToMarkdown(html) : null,
        contentText: html ? htmlToPlainText(html) : null,
        fulltextStatus: status,
        imageId,
        imageUrl,
      })
      .where(eq(entries.id, entry.id))
      .run();
    if (entry.link) {
      recordEvent(this.db, {
        userId: entry.userId,
        type: 'entry.fulltext',
        entryId: entry.id,
        feedId: entry.feedId ?? null,
        value: full ? 1 : 0,
      });
    }
  }

  // ---- Feed-Icons ---------------------------------------------------------------

  async processIcons(limit = 3, now = new Date()): Promise<number> {
    const due = this.db
      .select({ id: feeds.id, userId: feeds.userId, url: feeds.url, siteUrl: feeds.siteUrl })
      .from(feeds)
      .innerJoin(users, eq(users.id, feeds.userId))
      .where(
        and(
          eq(users.disabled, false),
          or(
            isNull(feeds.iconCheckedAt),
            lt(feeds.iconCheckedAt, new Date(now.getTime() - ICON_REFRESH_MS)),
          ),
        ),
      )
      .limit(limit)
      .all();
    for (const feed of due) {
      let iconId: number | null = null;
      for (const candidate of await this.iconCandidates(feed.siteUrl ?? feed.url)) {
        try {
          iconId = (await this.images.fetch(feed.userId, 'icon', candidate)).id;
          break;
        } catch {
          /* nächsten Kandidaten probieren */
        }
      }
      this.db
        .update(feeds)
        .set({ iconImageId: iconId, iconCheckedAt: now })
        .where(eq(feeds.id, feed.id))
        .run();
    }
    return due.length;
  }

  private async iconCandidates(pageUrl: string): Promise<string[]> {
    let origin: string;
    try {
      origin = new URL(pageUrl).origin;
    } catch {
      return [];
    }
    const found: { url: string; score: number }[] = [];
    try {
      const res = await this.http.get(origin + '/', {
        headers: { accept: 'text/html' },
        maxBytes: 2 * 1024 * 1024,
      });
      if (res.status >= 200 && res.status < 300) {
        const doc = parseHtmlDocument(decodeBody(res.body, res.headers.get('content-type')));
        for (const link of doc.querySelectorAll('link[rel][href]')) {
          const rel = (link.getAttribute('rel') ?? '').toLowerCase();
          if (!/\bicon\b|apple-touch-icon/.test(rel)) continue;
          const type = link.getAttribute('type') ?? '';
          if (type.includes('svg') || /\.svg(\?|$)/i.test(link.getAttribute('href')!)) continue;
          const size = Number(/(\d+)x\d+/.exec(link.getAttribute('sizes') ?? '')?.[1] ?? 0);
          const score =
            (rel.includes('apple-touch-icon') ? 180 : size || 32) + (type.includes('png') ? 1 : 0);
          try {
            found.push({ url: new URL(link.getAttribute('href')!, res.url).toString(), score });
          } catch {
            /* ungültig */
          }
        }
      }
    } catch {
      /* Seite nicht erreichbar: nur /favicon.ico probieren */
    }
    found.sort((a, b) => b.score - a.score);
    return [...new Set([...found.map((f) => f.url), `${origin}/favicon.ico`])].slice(0, 5);
  }
}
