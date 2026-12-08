import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { entries, feeds, settings } from '../db/schema.js';
import { inheritedState } from '../entries/duplicates.js';
import { recordEvent } from '../events/record.js';
import { HttpError, type HttpClient, type HttpResult } from '../net/http-client.js';
import { tombstonedHashes } from '../retention/cleanup.js';
import { dedupHash } from './dedup.js';
import { matchesFilters } from './filters.js';
import { FeedParseError, parseFeedBody, type ParseOptions, type ParsedFeed } from './parse.js';
import { computeNextFetch, parseRetryAfter } from './schedule.js';

export const FEED_ACCEPT =
  'application/rss+xml, application/atom+xml, application/feed+json, application/json;q=0.9, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.8';

export interface FetchOutcome {
  ok: boolean;
  status: number | null;
  newEntries: number;
  error: string | null;
  durationMs: number;
}

export class FeedStatusError extends Error {
  constructor(
    public readonly status: number,
    public readonly retryAfterMs?: number,
  ) {
    super(`Server antwortet mit Status ${status}`);
    this.name = 'FeedStatusError';
  }
}

export function describeFetchError(error: unknown): string {
  if (
    error instanceof HttpError ||
    error instanceof FeedParseError ||
    error instanceof FeedStatusError
  ) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

/** Lädt eine Feed-Adresse und parst sie. Wirft bei Netzwerk-, Status- oder Formatfehlern. */
export async function loadFeed(
  http: HttpClient,
  url: string,
  headers: Record<string, string> = {},
  options: ParseOptions = {},
): Promise<{ result: HttpResult; parsed: ParsedFeed | null }> {
  const result = await http.get(url, { headers: { accept: FEED_ACCEPT, ...headers } });
  if (result.status === 304) return { result, parsed: null };
  if (result.status < 200 || result.status >= 300) {
    throw new FeedStatusError(
      result.status,
      parseRetryAfter(result.headers.get('retry-after'), new Date()),
    );
  }
  return {
    result,
    parsed: parseFeedBody(result.body, result.headers.get('content-type'), result.url, options),
  };
}

/** Speichert neue Einträge; vorhandene (gleicher Dubletten-Hash) werden übersprungen. */
export function storeEntries(
  db: Db,
  feed: { id: number; userId: number },
  parsed: ParsedFeed,
  now: Date,
): number[] {
  const hashed = parsed.items.map((item) => ({ item, hash: dedupHash(item) }));
  const rules =
    db.select({ filters: feeds.filters }).from(feeds).where(eq(feeds.id, feed.id)).get()?.filters ??
    [];
  // Gelöschte Einträge (Kennzeichen) nicht erneut übernehmen.
  const deleted = tombstonedHashes(
    db,
    feed.id,
    hashed.map((h) => h.hash),
  );
  return db.transaction((tx) => {
    const inserted: number[] = [];
    for (const { item, hash } of hashed) {
      if (deleted.has(hash)) continue;
      const res = tx
        .insert(entries)
        .values({
          userId: feed.userId,
          feedId: feed.id,
          dedupHash: hash,
          guid: item.guid ?? null,
          link: item.link ?? null,
          title: item.title,
          author: item.author ?? null,
          publishedAt: item.publishedAt ?? null,
          fetchedAt: now,
          summaryHtml: item.html ?? null,
          summaryText: item.text ?? null,
          imageUrl: item.imageUrl ?? null,
          filtered: matchesFilters(rules, { title: item.title, summaryText: item.text ?? null }),
          // Derselbe Beitrag in einem anderen Feed: dessen Lesestatus übernehmen.
          ...inheritedState(db, feed.userId, feed.id, item.title),
        })
        .onConflictDoNothing()
        .returning({ id: entries.id })
        .get();
      if (res) inserted.push(res.id);
    }
    return inserted;
  });
}

/** Wird mit den IDs neu gespeicherter Einträge aufgerufen (z. B. für Benachrichtigungen). */
export type NewEntriesHook = (userId: number, feedId: number, entryIds: number[]) => void;

/** Ruft einen Feed ab, speichert neue Einträge und aktualisiert Status und nächsten Termin. */
export async function fetchFeed(
  db: Db,
  http: HttpClient,
  feedId: number,
  onNewEntries?: NewEntriesHook,
): Promise<FetchOutcome> {
  const feed = db
    .select({
      id: feeds.id,
      userId: feeds.userId,
      url: feeds.url,
      etag: feeds.etag,
      lastModified: feeds.lastModified,
      errorCount: feeds.errorCount,
      intervalMinutes: feeds.intervalMinutes,
      defaultInterval: settings.fetchIntervalMinutes,
    })
    .from(feeds)
    .innerJoin(settings, eq(settings.userId, feeds.userId))
    .where(eq(feeds.id, feedId))
    .get();
  if (!feed) throw new Error(`Feed ${feedId} nicht gefunden`);

  const interval = feed.intervalMinutes ?? feed.defaultInterval;
  const started = Date.now();
  const conditional: Record<string, string> = {};
  if (feed.etag) conditional['if-none-match'] = feed.etag;
  if (feed.lastModified) conditional['if-modified-since'] = feed.lastModified;

  let outcome: FetchOutcome;
  try {
    // Bekannte (auch gelöschte) Einträge vor der Bereinigung aussortieren.
    const known = new Set(
      (
        db.$client
          .prepare(
            'SELECT dedup_hash AS h FROM entries WHERE feed_id = ? UNION SELECT dedup_hash FROM entry_tombstones WHERE feed_id = ?',
          )
          .all(feed.id, feed.id) as { h: string }[]
      ).map((r) => r.h),
    );
    const { result, parsed } = await loadFeed(http, feed.url, conditional, {
      skip: (h) => known.has(h),
    });
    const now = new Date();
    const newIds = parsed ? storeEntries(db, feed, parsed, now) : [];
    const newEntries = newIds.length;
    if (newIds.length > 0) onNewEntries?.(feed.userId, feed.id, newIds);
    db.update(feeds)
      .set({
        ...(parsed
          ? {
              title: parsed.title,
              siteUrl: parsed.siteUrl ?? null,
              description: parsed.description ?? null,
              etag: result.headers.get('etag'),
              lastModified: result.headers.get('last-modified'),
            }
          : {}),
        lastFetchedAt: now,
        lastSuccessAt: now,
        errorCount: 0,
        lastError: null,
        nextFetchAt: computeNextFetch(now, interval, 0),
      })
      .where(eq(feeds.id, feed.id))
      .run();
    outcome = {
      ok: true,
      status: result.status,
      newEntries,
      error: null,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    const now = new Date();
    const errorCount = feed.errorCount + 1;
    const message = describeFetchError(error);
    const retryAfter = error instanceof FeedStatusError ? error.retryAfterMs : undefined;
    db.update(feeds)
      .set({
        lastFetchedAt: now,
        errorCount,
        lastError: message,
        nextFetchAt: computeNextFetch(now, interval, errorCount, retryAfter),
      })
      .where(eq(feeds.id, feed.id))
      .run();
    outcome = {
      ok: false,
      status: error instanceof FeedStatusError ? error.status : null,
      newEntries: 0,
      error: message,
      durationMs: Date.now() - started,
    };
  }

  recordEvent(db, {
    userId: feed.userId,
    type: 'feed.fetch',
    feedId: feed.id,
    value: outcome.newEntries,
    meta: {
      ok: outcome.ok,
      status: outcome.status,
      durationMs: outcome.durationMs,
      ...(outcome.error ? { error: outcome.error } : {}),
    },
  });
  return outcome;
}
