import { and, desc, eq, inArray, lt, lte, max, ne, or, sql, type SQL } from 'drizzle-orm';
import type {
  Entry,
  EntryCounts,
  EntryDetail,
  EntryDuplicate,
  EntryImage,
  EntryPage,
  EntryState,
} from '@rss-gucker/shared';
import type { Db } from '../db/client.js';
import { getAiResult } from '../ai/service.js';
import { aiResults, categories, entries, feeds } from '../db/schema.js';
import { notFound } from '../lib/errors.js';
import { notHiddenDuplicate, syncDuplicateState } from './duplicates.js';

export type EntrySort = 'published' | 'seen' | 'read' | 'later';

export interface EntryQuery {
  state?: EntryState | undefined;
  feedId?: number | undefined;
  categoryId?: number | undefined;
  readLater?: boolean | undefined;
  /** true: nur gefilterte Einträge (Ansicht „Gefiltert“). */
  filtered?: boolean | undefined;
  sort: EntrySort;
  limit: number;
  cursor?: string | undefined;
}

const sortKeys: Record<EntrySort, SQL<number>> = {
  published: sql<number>`coalesce(${entries.publishedAt}, ${entries.fetchedAt})`,
  seen: sql<number>`coalesce(${entries.seenAt}, ${entries.readAt}, ${entries.fetchedAt})`,
  read: sql<number>`coalesce(${entries.readAt}, ${entries.fetchedAt})`,
  later: sql<number>`coalesce(${entries.readLaterAt}, ${entries.fetchedAt})`,
};

export const imagePath = (id: number | null) => (id ? `/api/images/${id}` : null);

function encodeCursor(sortKey: number, id: number): string {
  return Buffer.from(`${sortKey}:${id}`).toString('base64url');
}

function decodeCursor(cursor: string): { sortKey: number; id: number } | null {
  const [a, b] = Buffer.from(cursor, 'base64url').toString().split(':');
  const sortKey = Number(a);
  const id = Number(b);
  return Number.isFinite(sortKey) && Number.isInteger(id) ? { sortKey, id } : null;
}

const iso = (d: Date | null) => d?.toISOString() ?? null;

/** Ohne Bild, aber Volltext (und damit og:image) steht noch aus. */
const isImagePending = (e: { imageId: number | null; fulltextStatus: string }) =>
  e.imageId === null && e.fulltextStatus === 'pending';

function toEntry(
  e: typeof entries.$inferSelect,
  feedTitle: string,
  categoryId: number,
  feedIconId: number | null,
  aiRelevance: number | null = null,
  duplicates: EntryDuplicate[] = [],
): Entry {
  return {
    id: e.id,
    feedId: e.feedId,
    feedTitle,
    categoryId,
    title: e.title,
    link: e.link,
    author: e.author,
    publishedAt: iso(e.publishedAt),
    fetchedAt: e.fetchedAt.toISOString(),
    summaryText: e.summaryText,
    imageUrl: imagePath(e.imageId),
    imagePending: isImagePending(e),
    feedIconUrl: imagePath(feedIconId),
    state: e.state,
    readLater: e.readLater,
    filtered: e.filtered,
    aiRelevance,
    duplicates,
  };
}

const feedTitle = sql<string>`coalesce(${feeds.customTitle}, ${feeds.title})`;

/**
 * Doppelte Beiträge: Einträge mit genau gleichem Titel in anderen Feeds desselben Nutzers.
 * Je anderem Feed zählt nur der neueste; Einträge im selben Feed (erneut veröffentlicht)
 * zählen nicht.
 */
export function findDuplicates(
  db: Db,
  userId: number,
  items: readonly { id: number; feedId: number; title: string }[],
): Map<number, EntryDuplicate[]> {
  const result = new Map<number, EntryDuplicate[]>();
  const titles = [...new Set(items.map((e) => e.title).filter((t) => t.trim() !== ''))];
  if (titles.length === 0) return result;
  const published = sortKeys.published;
  const rows = db
    .select({
      id: entries.id,
      title: entries.title,
      feedId: entries.feedId,
      feedTitle,
      categoryId: feeds.categoryId,
      iconId: feeds.iconImageId,
      publishedAt: published,
    })
    .from(entries)
    .innerJoin(feeds, eq(feeds.id, entries.feedId))
    .where(and(eq(entries.userId, userId), inArray(entries.title, titles)))
    .orderBy(desc(published), desc(entries.id))
    .all();
  const byTitle = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byTitle.get(row.title) ?? [];
    list.push(row);
    byTitle.set(row.title, list);
  }
  for (const item of items) {
    const seenFeeds = new Set([item.feedId]);
    const duplicates: EntryDuplicate[] = [];
    for (const row of byTitle.get(item.title) ?? []) {
      if (seenFeeds.has(row.feedId)) continue;
      seenFeeds.add(row.feedId);
      duplicates.push({
        id: row.id,
        feedId: row.feedId,
        feedTitle: row.feedTitle,
        categoryId: row.categoryId,
        feedIconUrl: imagePath(row.iconId),
        publishedAt: new Date(row.publishedAt).toISOString(),
      });
    }
    if (duplicates.length > 0) result.set(item.id, duplicates);
  }
  return result;
}

export function listEntries(db: Db, userId: number, q: EntryQuery): EntryPage {
  const sortKey = sortKeys[q.sort];
  const conditions: SQL[] = [eq(entries.userId, userId)];
  if (q.feedId) conditions.push(eq(entries.feedId, q.feedId));
  if (q.categoryId) conditions.push(eq(feeds.categoryId, q.categoryId));
  if (q.state) conditions.push(eq(entries.state, q.state));
  if (q.readLater !== undefined) conditions.push(eq(entries.readLater, q.readLater));
  if (q.filtered) conditions.push(eq(entries.filtered, true));
  // Gefilterte Einträge bleiben ausgeblendet – außer selbst vorgemerkte unter „Später lesen“.
  else if (q.readLater !== true) conditions.push(eq(entries.filtered, false));
  // Doppelte Beiträge nur einmal zeigen – außer in der Ansicht eines einzelnen Feeds und bei
  // „Gefiltert“/„Später lesen“ (dort zählt der konkrete Eintrag).
  if (!q.feedId && !q.filtered && q.readLater !== true) conditions.push(notHiddenDuplicate);
  const cursor = q.cursor ? decodeCursor(q.cursor) : null;
  if (cursor) {
    conditions.push(
      or(lt(sortKey, cursor.sortKey), and(eq(sortKey, cursor.sortKey), lt(entries.id, cursor.id)))!,
    );
  }

  const rows = db
    .select({
      entry: entries,
      sortKey,
      feedTitle,
      categoryId: feeds.categoryId,
      iconId: feeds.iconImageId,
      ai: aiResults.relevance,
    })
    .from(entries)
    .innerJoin(feeds, eq(feeds.id, entries.feedId))
    .leftJoin(aiResults, eq(aiResults.entryId, entries.id))
    .where(and(...conditions))
    .orderBy(desc(sortKey), desc(entries.id))
    .limit(q.limit + 1)
    .all();

  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  const duplicates = findDuplicates(
    db,
    userId,
    page.map((r) => r.entry),
  );
  const snapshotId =
    db
      .select({ id: max(entries.id) })
      .from(entries)
      .where(eq(entries.userId, userId))
      .get()?.id ?? 0;
  return {
    items: page.map((r) =>
      toEntry(r.entry, r.feedTitle, r.categoryId, r.iconId, r.ai, duplicates.get(r.entry.id)),
    ),
    nextCursor: rows.length > q.limit && last ? encodeCursor(last.sortKey, last.entry.id) : null,
    snapshotId,
  };
}

export function getEntry(db: Db, userId: number, id: number): EntryDetail {
  const row = db
    .select({
      entry: entries,
      feedTitle,
      iconId: feeds.iconImageId,
      siteUrl: feeds.siteUrl,
      categoryId: categories.id,
      categoryName: categories.name,
      categoryColor: categories.color,
    })
    .from(entries)
    .innerJoin(feeds, eq(feeds.id, entries.feedId))
    .innerJoin(categories, eq(categories.id, feeds.categoryId))
    .where(and(eq(entries.id, id), eq(entries.userId, userId)))
    .get();
  if (!row) throw notFound('Eintrag');
  const duplicates = findDuplicates(db, userId, [row.entry]).get(id);
  return {
    ...toEntry(row.entry, row.feedTitle, row.categoryId, row.iconId, null, duplicates),
    ...(() => {
      const ai = getAiResult(db, userId, id);
      return { ai, aiRelevance: ai?.relevance ?? null };
    })(),
    html: row.entry.contentHtml ?? row.entry.summaryHtml,
    fulltextStatus: row.entry.fulltextStatus,
    siteUrl: row.siteUrl,
    categoryName: row.categoryName,
    categoryColor: row.categoryColor,
    seenAt: iso(row.entry.seenAt),
    readAt: iso(row.entry.readAt),
  };
}

/** Einträge in gegebener Reihenfolge laden (z. B. Suchtreffer). */
export function loadEntries(db: Db, userId: number, ids: number[]): Entry[] {
  if (ids.length === 0) return [];
  const rows = db
    .select({
      entry: entries,
      feedTitle,
      categoryId: feeds.categoryId,
      iconId: feeds.iconImageId,
      ai: aiResults.relevance,
    })
    .from(entries)
    .innerJoin(feeds, eq(feeds.id, entries.feedId))
    .leftJoin(aiResults, eq(aiResults.entryId, entries.id))
    .where(and(eq(entries.userId, userId), inArray(entries.id, ids)))
    .all();
  const duplicates = findDuplicates(
    db,
    userId,
    rows.map((r) => r.entry),
  );
  const byId = new Map(
    rows.map((r) => [
      r.entry.id,
      toEntry(r.entry, r.feedTitle, r.categoryId, r.iconId, r.ai, duplicates.get(r.entry.id)),
    ]),
  );
  return ids.map((id) => byId.get(id)).filter((e): e is Entry => !!e);
}

/** Aktuellen Bildstand für einzelne Einträge des Nutzers liefern. */
export function entryImages(db: Db, userId: number, ids: number[]): EntryImage[] {
  if (ids.length === 0) return [];
  return db
    .select({
      id: entries.id,
      imageId: entries.imageId,
      fulltextStatus: entries.fulltextStatus,
    })
    .from(entries)
    .where(and(eq(entries.userId, userId), inArray(entries.id, ids)))
    .all()
    .map((e) => ({ id: e.id, imageUrl: imagePath(e.imageId), imagePending: isImagePending(e) }));
}

/** „Später lesen“ setzen oder aufheben. Solche Einträge sind von der Löschung ausgenommen. */
export function setReadLater(
  db: Db,
  userId: number,
  id: number,
  value: boolean,
  now = new Date(),
): boolean {
  const res = db
    .update(entries)
    .set({ readLater: value, readLaterAt: value ? now : null })
    .where(and(eq(entries.userId, userId), eq(entries.id, id), ne(entries.readLater, value)))
    .run();
  if (res.changes === 0) getEntry(db, userId, id);
  return res.changes > 0;
}

/** Ungelesen → gesehen (nur ungelesene; gelesene werden nicht zurückgestuft). */
export function markSeen(
  db: Db,
  userId: number,
  ids: number[],
  now = new Date(),
): Map<number, number> {
  const rows = db
    .update(entries)
    .set({ state: 'seen', seenAt: now })
    .where(and(eq(entries.userId, userId), eq(entries.state, 'unread'), inArray(entries.id, ids)))
    .returning({ id: entries.id, feedId: entries.feedId })
    .all();
  syncDuplicateState(
    db,
    userId,
    rows.map((r) => r.id),
    { state: 'seen', seenAt: now },
  );
  // Anzahl je Feed (für die Statistik)
  const byFeed = new Map<number, number>();
  rows.forEach((r) => byFeed.set(r.feedId, (byFeed.get(r.feedId) ?? 0) + 1));
  return byFeed;
}

/** Popup geöffnet: Eintrag gilt als gelesen. Liefert, ob sich der Zustand geändert hat. */
export function markRead(db: Db, userId: number, id: number, now = new Date()): boolean {
  const res = db
    .update(entries)
    .set({ state: 'read', readAt: now })
    .where(and(eq(entries.userId, userId), eq(entries.id, id), ne(entries.state, 'read')))
    .run();
  if (res.changes === 0)
    getEntry(db, userId, id); // wirft 404, falls der Eintrag fehlt
  else syncDuplicateState(db, userId, [id], { state: 'read', readAt: now });
  return res.changes > 0;
}

export function markUnread(db: Db, userId: number, id: number): boolean {
  const res = db
    .update(entries)
    .set({ state: 'unread', seenAt: null, readAt: null })
    .where(and(eq(entries.userId, userId), eq(entries.id, id), ne(entries.state, 'unread')))
    .run();
  if (res.changes === 0) getEntry(db, userId, id);
  else syncDuplicateState(db, userId, [id], { state: 'unread', seenAt: null, readAt: null });
  return res.changes > 0;
}

/** Alle ungelesenen bis `maxId` (optional einer Kategorie) als gelesen markieren. */
export function markAllRead(
  db: Db,
  userId: number,
  opts: { maxId: number; categoryId?: number | undefined },
  now = new Date(),
): number {
  const conditions: SQL[] = [
    eq(entries.userId, userId),
    eq(entries.state, 'unread'),
    eq(entries.filtered, false),
    lte(entries.id, opts.maxId),
  ];
  if (opts.categoryId) {
    conditions.push(
      inArray(
        entries.feedId,
        db
          .select({ id: feeds.id })
          .from(feeds)
          .where(and(eq(feeds.userId, userId), eq(feeds.categoryId, opts.categoryId))),
      ),
    );
  }
  conditions.push(notHiddenDuplicate);
  const ids = db
    .update(entries)
    .set({ state: 'read', readAt: now })
    .where(and(...conditions))
    .returning({ id: entries.id })
    .all()
    .map((r) => r.id);
  syncDuplicateState(db, userId, ids, { state: 'read', readAt: now });
  return ids.length;
}

export function countUnread(db: Db, userId: number): EntryCounts {
  const rows = db
    .select({ categoryId: feeds.categoryId, n: sql<number>`count(*)` })
    .from(entries)
    .innerJoin(feeds, eq(feeds.id, entries.feedId))
    .where(
      and(
        eq(entries.userId, userId),
        eq(entries.state, 'unread'),
        eq(entries.filtered, false),
        notHiddenDuplicate,
      ),
    )
    .groupBy(feeds.categoryId)
    .all();
  const byCategory: Record<number, number> = {};
  let unread = 0;
  for (const r of rows) {
    byCategory[r.categoryId] = r.n;
    unread += r.n;
  }
  const later = db
    .select({
      total: sql<number>`count(*)`,
      unread: sql<number>`coalesce(sum(${entries.state} = 'unread'), 0)`,
    })
    .from(entries)
    .where(and(eq(entries.userId, userId), eq(entries.readLater, true)))
    .get();
  const filtered =
    db
      .select({ n: sql<number>`count(*)` })
      .from(entries)
      .where(and(eq(entries.userId, userId), eq(entries.filtered, true)))
      .get()?.n ?? 0;
  return {
    unread,
    byCategory,
    readLater: { total: later?.total ?? 0, unread: later?.unread ?? 0 },
    filtered,
  };
}
