import { SNIPPET_MARK_END, SNIPPET_MARK_START } from '@rss-gucker/shared';
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { toAiResult } from '../ai/service.js';
import type { Db, DatabaseHandle } from '../db/client.js';
import { aiResults, categories, entries, feeds } from '../db/schema.js';
import { notFound } from '../lib/errors.js';
import { searchEntries } from '../search/service.js';
import type { ApiCategory, ApiEntry, ApiFeed, listEntriesQuery, searchQuery } from './schemas.js';

const feedTitle = sql<string>`coalesce(${feeds.customTitle}, ${feeds.title})`;

interface Options {
  content: boolean;
  html: boolean;
}

function selectEntries(db: Db) {
  return db
    .select({
      entry: entries,
      feedTitle,
      feedUrl: feeds.url,
      categoryId: categories.id,
      categoryName: categories.name,
      ai: aiResults,
    })
    .from(entries)
    .innerJoin(feeds, eq(feeds.id, entries.feedId))
    .innerJoin(categories, eq(categories.id, feeds.categoryId))
    .leftJoin(aiResults, eq(aiResults.entryId, entries.id))
    .$dynamic();
}

type Row = Awaited<ReturnType<ReturnType<typeof selectEntries>['all']>>[number];

function toApiEntry(r: Row, opts: Options): ApiEntry {
  const e = r.entry;
  return {
    id: e.id,
    title: e.title,
    link: e.link,
    author: e.author,
    publishedAt: e.publishedAt?.toISOString() ?? null,
    fetchedAt: e.fetchedAt.toISOString(),
    state: e.state,
    readLater: e.readLater,
    filtered: e.filtered,
    feed: { id: e.feedId, title: r.feedTitle, url: r.feedUrl },
    category: { id: r.categoryId, name: r.categoryName },
    imageSourceUrl: e.imageUrl,
    fulltext: e.fulltextStatus,
    ...(opts.content || opts.html
      ? {
          content: {
            markdown: opts.content ? (e.contentMarkdown ?? e.summaryText) : null,
            text: opts.content ? (e.contentText ?? e.summaryText) : null,
            ...(opts.html ? { html: e.contentHtml ?? e.summaryHtml } : {}),
          },
        }
      : {}),
    ai: r.ai ? toAiResult(r.ai) : null,
  };
}

function encodeCursor(key: number, id: number): string {
  return Buffer.from(`${key}:${id}`).toString('base64url');
}

function decodeCursor(cursor: string): { key: number; id: number } | null {
  const [a, b] = Buffer.from(cursor, 'base64url').toString().split(':');
  const key = Number(a);
  const id = Number(b);
  return Number.isFinite(key) && Number.isInteger(id) ? { key, id } : null;
}

export function listApiEntries(db: Db, userId: number, q: z.output<typeof listEntriesQuery>) {
  const when = sql<number>`coalesce(${entries.publishedAt}, ${entries.fetchedAt})`;
  const c: SQL[] = [eq(entries.userId, userId)];
  if (q.state) c.push(eq(entries.state, q.state));
  if (q.categoryId) c.push(eq(feeds.categoryId, q.categoryId));
  if (q.feedId) c.push(eq(entries.feedId, q.feedId));
  if (q.readLater !== undefined) c.push(eq(entries.readLater, q.readLater));
  // Gefilterte Einträge nur, wenn selbst unter „Später lesen“ vorgemerkt.
  if (q.readLater !== true) c.push(eq(entries.filtered, false));
  if (q.from) c.push(gte(when, new Date(q.from).getTime()));
  if (q.to) c.push(lte(when, new Date(q.to).getTime()));
  if (q.sinceId !== undefined) c.push(gt(entries.id, q.sinceId));
  if (q.since) c.push(gt(entries.fetchedAt, new Date(q.since)));
  const cursor = q.cursor ? decodeCursor(q.cursor) : null;
  if (cursor) {
    c.push(
      q.sort === 'id'
        ? gt(entries.id, cursor.id)
        : or(lt(when, cursor.key), and(eq(when, cursor.key), lt(entries.id, cursor.id)))!,
    );
  }

  const rows = selectEntries(db)
    .where(and(...c))
    .orderBy(...(q.sort === 'id' ? [asc(entries.id)] : [desc(when), desc(entries.id)]))
    .limit(q.limit + 1)
    .all();
  const page = rows.slice(0, q.limit);
  const last = page.at(-1)?.entry;
  const lastKey = last ? (last.publishedAt ?? last.fetchedAt).getTime() : 0;
  return {
    items: page.map((r) => toApiEntry(r, { content: q.content, html: q.html })),
    nextCursor: rows.length > q.limit && last ? encodeCursor(lastKey, last.id) : null,
  };
}

export function getApiEntry(db: Db, userId: number, id: number, opts: Options): ApiEntry {
  const row = selectEntries(db)
    .where(and(eq(entries.id, id), eq(entries.userId, userId)))
    .get();
  if (!row) throw notFound('Eintrag');
  return toApiEntry(row, opts);
}

export function searchApiEntries(
  database: DatabaseHandle,
  userId: number,
  q: z.output<typeof searchQuery>,
) {
  const result = searchEntries(database, userId, {
    q: q.q,
    state: q.state,
    categoryId: q.categoryId,
    feedId: q.feedId,
    sort: q.sort,
    limit: q.limit,
    offset: q.offset,
  });
  const ids = result.items.map((i) => i.id);
  const rows = ids.length
    ? selectEntries(database.db)
        .where(and(eq(entries.userId, userId), inArray(entries.id, ids)))
        .all()
    : [];
  const byId = new Map(rows.map((r) => [r.entry.id, r]));
  const markdownSnippet = (s: string) =>
    s.split(SNIPPET_MARK_START).join('**').split(SNIPPET_MARK_END).join('**');
  return {
    total: result.total,
    items: result.items
      .filter((hit) => byId.has(hit.id))
      .map((hit) => ({
        ...toApiEntry(byId.get(hit.id)!, { content: q.content, html: false }),
        snippet: markdownSnippet(hit.snippet),
      })),
  };
}

const unreadByFeed = sql<number>`(select count(*) from "entries" where "entries"."feed_id" = "feeds"."id" and "entries"."state" = 'unread' and "entries"."filtered" = 0)`;

export function listApiFeeds(db: Db, userId: number): ApiFeed[] {
  return db
    .select({
      feed: feeds,
      categoryName: categories.name,
      entryCount: sql<number>`(select count(*) from "entries" where "entries"."feed_id" = "feeds"."id")`,
      unreadCount: unreadByFeed,
    })
    .from(feeds)
    .innerJoin(categories, eq(categories.id, feeds.categoryId))
    .where(eq(feeds.userId, userId))
    .orderBy(sql`lower(coalesce(${feeds.customTitle}, ${feeds.title}))`)
    .all()
    .map(({ feed: f, categoryName, entryCount, unreadCount }) => ({
      id: f.id,
      title: f.customTitle ?? f.title,
      url: f.url,
      siteUrl: f.siteUrl,
      category: { id: f.categoryId, name: categoryName },
      paused: f.paused,
      lastSuccessAt: f.lastSuccessAt?.toISOString() ?? null,
      errorCount: f.errorCount,
      lastError: f.lastError,
      entryCount,
      unreadCount,
    }));
}

export function listApiCategories(db: Db, userId: number): ApiCategory[] {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      color: categories.color,
      feedCount: sql<number>`(select count(*) from "feeds" where "feeds"."category_id" = "categories"."id")`,
      unreadCount: sql<number>`(select count(*) from "entries" join "feeds" on "feeds"."id" = "entries"."feed_id" where "feeds"."category_id" = "categories"."id" and "entries"."state" = 'unread' and "entries"."filtered" = 0)`,
    })
    .from(categories)
    .where(eq(categories.userId, userId))
    .orderBy(asc(categories.position), sql`lower(${categories.name})`)
    .all();
}
