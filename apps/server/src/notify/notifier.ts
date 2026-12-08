import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { NotificationReason } from '@rss-gucker/shared';
import type { FastifyBaseLogger } from 'fastify';
import { sql } from 'drizzle-orm';
import { notHiddenDuplicate } from '../entries/duplicates.js';
import type { Db } from '../db/client.js';
import { entries, feeds, notifications, settings } from '../db/schema.js';
import { recordEvent } from '../events/record.js';
import { buildMessage, matchesKeywords, type Hit } from './message.js';
import { PushoverError, type PushoverClient, type PushoverMessage } from './pushover.js';

const FLUSH_MS = 60_000;

interface UserNotifySettings {
  userKey: string;
  appToken: string;
  keywords: string;
  aiEnabled: boolean;
  aiThreshold: number;
}

/**
 * Sammelt Treffer (Feed mit „Benachrichtigen“, Stichwörter, KI-Relevanz) und sendet je
 * Nutzer eine gebündelte Pushover-Nachricht – nach jedem Abruflauf bzw. spätestens
 * nach einer Minute. Jeder Eintrag wird höchstens einmal gemeldet.
 */
export class Notifier {
  private readonly queue = new Map<number, Map<number, NotificationReason>>();
  private timer: NodeJS.Timeout | undefined;
  private flushing: Promise<void> | undefined;

  constructor(
    private readonly db: Db,
    private readonly pushover: PushoverClient,
    private readonly log: FastifyBaseLogger,
    private readonly publicUrl: string | undefined,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.flush(), FLUSH_MS);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.flush();
  }

  private settingsOf(userId: number): UserNotifySettings | null {
    const s = this.db.select().from(settings).where(eq(settings.userId, userId)).get();
    if (!s?.pushoverUserKey || !s.pushoverAppToken) return null;
    return {
      userKey: s.pushoverUserKey,
      appToken: s.pushoverAppToken,
      keywords: s.notifyKeywords,
      aiEnabled: s.notifyAiEnabled,
      aiThreshold: s.notifyAiThreshold,
    };
  }

  private add(userId: number, entryId: number, reason: NotificationReason): void {
    let user = this.queue.get(userId);
    if (!user) this.queue.set(userId, (user = new Map()));
    if (!user.has(entryId)) user.set(entryId, reason);
  }

  pending(userId: number): number {
    return this.queue.get(userId)?.size ?? 0;
  }

  /** Neue Einträge aus einem Abruf prüfen (Feed-Schalter, Stichwörter). */
  collectNewEntries(userId: number, feedId: number, entryIds: number[]): void {
    if (entryIds.length === 0) return;
    const s = this.settingsOf(userId);
    if (!s) return;
    const feed = this.db
      .select({ notify: feeds.notify })
      .from(feeds)
      .where(eq(feeds.id, feedId))
      .get();
    if (feed?.notify) {
      entryIds.forEach((id) => this.add(userId, id, 'feed'));
      return;
    }
    if (!s.keywords.trim()) return;
    const rows = this.db
      .select({ id: entries.id, title: entries.title, text: entries.summaryText })
      .from(entries)
      .where(inArray(entries.id, entryIds))
      .all();
    for (const row of rows) {
      if (matchesKeywords(`${row.title}\n${row.text ?? ''}`, s.keywords))
        this.add(userId, row.id, 'keyword');
    }
  }

  /** KI-Ergebnis abgelegt: bei Erreichen des Schwellwerts melden (wenn eingeschaltet). */
  collectAi(userId: number, entryId: number, relevance: number): void {
    const s = this.settingsOf(userId);
    if (s?.aiEnabled && relevance >= s.aiThreshold) this.add(userId, entryId, 'ai');
  }

  /** Alle gesammelten Treffer senden (je Nutzer eine Nachricht). */
  async flush(): Promise<void> {
    if (this.flushing) return this.flushing;
    this.flushing = this.doFlush().finally(() => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  private async doFlush(): Promise<void> {
    const batches = [...this.queue.entries()];
    this.queue.clear();
    for (const [userId, reasons] of batches) {
      const s = this.settingsOf(userId);
      if (!s) continue;
      const rows = this.db
        .select({
          id: entries.id,
          title: entries.title,
          link: entries.link,
          feedTitle: sql<string>`coalesce(${feeds.customTitle}, ${feeds.title})`,
        })
        .from(entries)
        .innerJoin(feeds, eq(feeds.id, entries.feedId))
        .where(
          and(
            eq(entries.userId, userId),
            inArray(entries.id, [...reasons.keys()]),
            isNull(entries.notifiedAt),
            eq(entries.filtered, false),
            // Derselbe Beitrag aus einem anderen Feed wurde bereits gemeldet.
            notHiddenDuplicate,
          ),
        )
        .all();
      if (rows.length === 0) continue;
      const hits: Hit[] = rows.map((r) => ({
        entryId: r.id,
        title: r.title,
        link: r.link,
        feedTitle: r.feedTitle,
        reason: reasons.get(r.id)!,
      }));
      await this.deliver(userId, s, buildMessage(hits, this.publicUrl), hits);
    }
  }

  private async deliver(
    userId: number,
    s: UserNotifySettings,
    message: PushoverMessage,
    hits: Hit[],
  ): Promise<boolean> {
    const counts: Partial<Record<NotificationReason, number>> = {};
    hits.forEach((h) => (counts[h.reason] = (counts[h.reason] ?? 0) + 1));
    const now = new Date();
    let error: string | null = null;
    try {
      await this.pushover.send({ appToken: s.appToken, userKey: s.userKey }, message);
    } catch (e) {
      error = e instanceof PushoverError ? e.message : String(e);
      this.log.warn({ userId, error }, 'Pushover-Nachricht fehlgeschlagen');
    }
    const entryIds = hits.filter((h) => h.reason !== 'test').map((h) => h.entryId);
    if (!error && entryIds.length) {
      this.db.update(entries).set({ notifiedAt: now }).where(inArray(entries.id, entryIds)).run();
    }
    this.db
      .insert(notifications)
      .values({
        userId,
        sentAt: now,
        entryCount: entryIds.length,
        reasons: counts,
        title: message.title,
        ok: !error,
        error,
      })
      .run();
    recordEvent(this.db, {
      userId,
      type: error ? 'notification.failed' : 'notification.sent',
      value: entryIds.length,
      meta: { reasons: counts },
    });
    return !error;
  }

  /** Testnachricht mit den gespeicherten Zugangsdaten. */
  async sendTest(userId: number): Promise<{ ok: boolean; error: string | null }> {
    const s = this.settingsOf(userId);
    if (!s) return { ok: false, error: 'Bitte zuerst Nutzerschlüssel und App-Token speichern.' };
    const ok = await this.deliver(
      userId,
      s,
      {
        title: 'RSS Gucker',
        message: 'Testnachricht: Pushover ist richtig eingerichtet.',
        ...(this.publicUrl ? { url: this.publicUrl } : {}),
      },
      [{ entryId: 0, title: 'Test', link: null, feedTitle: '', reason: 'test' }],
    );
    if (ok) return { ok: true, error: null };
    const last = this.db
      .select({ error: notifications.error })
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(sql`${notifications.id} desc`)
      .get();
    return { ok: false, error: last?.error ?? 'Unbekannter Fehler' };
  }
}
