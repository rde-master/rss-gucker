import { and, eq, sql } from 'drizzle-orm';
import type { CreateFeedRequest, Feed, FeedCandidate, UpdateFeedRequest } from '@rss-gucker/shared';
import type { Db } from '../db/client.js';
import { categories, feeds, settings } from '../db/schema.js';
import { recordEvent } from '../events/record.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { HttpError, type HttpClient } from '../net/http-client.js';
import { discoverFeeds, normalizeInputUrl } from './discover.js';
import { applyFilters } from './filters.js';
import {
  describeFetchError,
  fetchFeed,
  loadFeed,
  storeEntries,
  type FetchOutcome,
  type NewEntriesHook,
} from './fetcher.js';
import { recordOutcomes } from '../stats/rollup.js';
import { computeNextFetch } from './schedule.js';

const iso = (d: Date | null) => d?.toISOString() ?? null;

export class FeedService {
  constructor(
    private readonly db: Db,
    private readonly http: HttpClient,
    private readonly onNewEntries?: NewEntriesHook,
    private readonly afterRefresh?: () => Promise<void>,
  ) {}

  private select(userId: number) {
    return this.db
      .select({
        feed: feeds,
        defaultInterval: settings.fetchIntervalMinutes,
        entryCount: sql<number>`(select count(*) from "entries" where "entries"."feed_id" = "feeds"."id")`,
        filteredCount: sql<number>`(select count(*) from "entries" where "entries"."feed_id" = "feeds"."id" and "entries"."filtered" = 1)`,
        runs7d: sql<number>`(select count(*) from "events" where "events"."feed_id" = "feeds"."id" and "events"."type" = 'feed.fetch' and "events"."created_at" > (unixepoch() - 7 * 86400) * 1000)`,
        errors7d: sql<number>`(select count(*) from "events" where "events"."feed_id" = "feeds"."id" and "events"."type" = 'feed.fetch' and json_extract("events"."meta", '$.ok') = 0 and "events"."created_at" > (unixepoch() - 7 * 86400) * 1000)`,
        lastNewEntry: sql<
          number | null
        >`(select max("fetched_at") from "entries" where "entries"."feed_id" = "feeds"."id")`,
      })
      .from(feeds)
      .innerJoin(settings, eq(settings.userId, feeds.userId))
      .where(eq(feeds.userId, userId))
      .$dynamic();
  }

  private toDto(row: {
    feed: typeof feeds.$inferSelect;
    defaultInterval: number;
    entryCount: number;
    filteredCount: number;
    runs7d: number;
    errors7d: number;
    lastNewEntry: number | null;
  }): Feed {
    const f = row.feed;
    return {
      id: f.id,
      url: f.url,
      siteUrl: f.siteUrl,
      title: f.customTitle ?? f.title,
      feedTitle: f.title,
      customTitle: f.customTitle,
      description: f.description,
      categoryId: f.categoryId,
      intervalMinutes: f.intervalMinutes,
      effectiveIntervalMinutes: f.intervalMinutes ?? row.defaultInterval,
      notify: f.notify,
      paused: f.paused,
      lastFetchedAt: iso(f.lastFetchedAt),
      lastSuccessAt: iso(f.lastSuccessAt),
      nextFetchAt: iso(f.nextFetchAt),
      errorCount: f.errorCount,
      lastError: f.lastError,
      entryCount: row.entryCount,
      filters: f.filters,
      filteredCount: row.filteredCount,
      iconUrl: f.iconImageId ? `/api/images/${f.iconImageId}` : null,
      health: {
        runs7d: row.runs7d,
        errors7d: row.errors7d,
        lastNewEntryAt: row.lastNewEntry ? new Date(row.lastNewEntry).toISOString() : null,
      },
      createdAt: f.createdAt.toISOString(),
    };
  }

  list(userId: number): Feed[] {
    return this.select(userId)
      .orderBy(sql`lower(coalesce(${feeds.customTitle}, ${feeds.title}))`)
      .all()
      .map((row) => this.toDto(row));
  }

  get(userId: number, id: number): Feed {
    const row = this.select(userId)
      .where(and(eq(feeds.userId, userId), eq(feeds.id, id)))
      .get();
    if (!row) throw notFound('Feed');
    return this.toDto(row);
  }

  private assertCategory(userId: number, categoryId: number): void {
    const found = this.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, categoryId), eq(categories.userId, userId)))
      .get();
    if (!found) throw badRequest('Diese Kategorie gibt es nicht', 'invalid_category');
  }

  async discover(userId: number, url: string): Promise<FeedCandidate[]> {
    const candidates = await discoverFeeds(this.http, url);
    recordEvent(this.db, { userId, type: 'feed.discover', value: candidates.length });
    return candidates;
  }

  async create(userId: number, input: CreateFeedRequest): Promise<Feed> {
    this.assertCategory(userId, input.categoryId);
    const url = normalizeInputUrl(input.url);

    let loaded;
    try {
      loaded = await loadFeed(this.http, url);
    } catch (error) {
      const code =
        error instanceof HttpError && error.code === 'blocked' ? 'blocked' : 'fetch_failed';
      throw badRequest(`Feed konnte nicht geladen werden: ${describeFetchError(error)}`, code);
    }
    const parsed = loaded.parsed!;
    const finalUrl = loaded.result.url;
    const exists = this.db
      .select({ id: feeds.id })
      .from(feeds)
      .where(and(eq(feeds.userId, userId), sql`${feeds.url} in (${url}, ${finalUrl})`))
      .get();
    if (exists) throw conflict('Dieser Feed ist bereits angelegt', 'feed_exists');

    const now = new Date();
    const interval =
      input.intervalMinutes ??
      this.db.select().from(settings).where(eq(settings.userId, userId)).get()!
        .fetchIntervalMinutes;
    const created = this.db
      .insert(feeds)
      .values({
        userId,
        categoryId: input.categoryId,
        url: finalUrl,
        siteUrl: parsed.siteUrl ?? null,
        title: parsed.title,
        customTitle: input.title?.trim() || null,
        description: parsed.description ?? null,
        intervalMinutes: input.intervalMinutes ?? null,
        notify: input.notify ?? false,
        etag: loaded.result.headers.get('etag'),
        lastModified: loaded.result.headers.get('last-modified'),
        lastFetchedAt: now,
        lastSuccessAt: now,
        nextFetchAt: computeNextFetch(now, interval, 0),
      })
      .returning({ id: feeds.id })
      .get();
    // Erstimport: keine Benachrichtigungen (sonst käme der ganze Feed auf einmal).
    const newEntries = storeEntries(this.db, { id: created.id, userId }, parsed, now).length;
    recordEvent(this.db, { userId, type: 'feed.created', feedId: created.id });
    recordEvent(this.db, {
      userId,
      type: 'feed.fetch',
      feedId: created.id,
      value: newEntries,
      meta: { ok: true, status: loaded.result.status, initial: true },
    });
    return this.get(userId, created.id);
  }

  update(userId: number, id: number, patch: UpdateFeedRequest): Feed {
    const current = this.get(userId, id);
    if (patch.categoryId !== undefined) this.assertCategory(userId, patch.categoryId);
    const set: Partial<typeof feeds.$inferInsert> = {};
    if (patch.title !== undefined) set.customTitle = patch.title?.trim() || null;
    if (patch.categoryId !== undefined) set.categoryId = patch.categoryId;
    if (patch.notify !== undefined) set.notify = patch.notify;
    if (patch.intervalMinutes !== undefined) set.intervalMinutes = patch.intervalMinutes;
    if (patch.paused !== undefined) set.paused = patch.paused;
    if (patch.filters !== undefined) set.filters = patch.filters;
    // Fortsetzen oder neues Intervall: bald wieder abrufen statt alten Termin abzuwarten.
    if (patch.paused === false && current.paused) set.nextFetchAt = new Date();
    if (patch.intervalMinutes !== undefined && current.lastFetchedAt) {
      const interval = patch.intervalMinutes ?? current.effectiveIntervalMinutes;
      set.nextFetchAt = computeNextFetch(
        new Date(current.lastFetchedAt),
        interval,
        current.errorCount,
      );
    }
    if (Object.keys(set).length > 0) {
      this.db
        .update(feeds)
        .set(set)
        .where(and(eq(feeds.id, id), eq(feeds.userId, userId)))
        .run();
      recordEvent(this.db, {
        userId,
        type: 'feed.updated',
        feedId: id,
        meta: { fields: Object.keys(set) },
      });
    }
    // Regeln rückwirkend auf alle vorhandenen Einträge des Feeds anwenden.
    if (patch.filters !== undefined) applyFilters(this.db, userId, id, patch.filters);
    return this.get(userId, id);
  }

  remove(userId: number, id: number): void {
    this.get(userId, id);
    // Ausgang der Einträge für die Statistik festhalten, bevor sie mit dem Feed verschwinden.
    recordOutcomes(this.db.$client, 'feed_id = ? AND user_id = ?', [id, userId]);
    const res = this.db
      .delete(feeds)
      .where(and(eq(feeds.id, id), eq(feeds.userId, userId)))
      .run();
    if (res.changes === 0) throw notFound('Feed');
    recordEvent(this.db, { userId, type: 'feed.deleted', feedId: id });
  }

  async refresh(userId: number, id: number): Promise<{ feed: Feed; outcome: FetchOutcome }> {
    this.get(userId, id);
    const outcome = await fetchFeed(this.db, this.http, id, this.onNewEntries);
    await this.afterRefresh?.();
    return { feed: this.get(userId, id), outcome };
  }
}
