import { and, desc, eq, lt, or, sql, type SQL } from 'drizzle-orm';
import type { EntryPage } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { entries, feeds } from '../db/schema.js';
import { parse } from '../lib/validate.js';

const querySchema = z.object({
  feedId: z.coerce.number().int().positive().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  state: z.enum(['unread', 'seen', 'read']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(100).optional(),
});

function encodeCursor(sortKey: number, id: number): string {
  return Buffer.from(`${sortKey}:${id}`).toString('base64url');
}

function decodeCursor(cursor: string): { sortKey: number; id: number } | null {
  const [a, b] = Buffer.from(cursor, 'base64url').toString().split(':');
  const sortKey = Number(a);
  const id = Number(b);
  return Number.isFinite(sortKey) && Number.isInteger(id) ? { sortKey, id } : null;
}

/** Einfache Eintragsliste (Phase 2: zur Kontrolle der Abrufe), neueste zuerst. */
export const entryRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.addHook('preHandler', requireUser);

  app.get('/', async (request): Promise<EntryPage> => {
    const user = currentUser(request);
    const q = parse(querySchema, request.query);
    const sortKey = sql<number>`coalesce(${entries.publishedAt}, ${entries.fetchedAt})`;
    const conditions: SQL[] = [eq(entries.userId, user.id)];
    if (q.feedId) conditions.push(eq(entries.feedId, q.feedId));
    if (q.categoryId) conditions.push(eq(feeds.categoryId, q.categoryId));
    if (q.state) conditions.push(eq(entries.state, q.state));
    const cursor = q.cursor ? decodeCursor(q.cursor) : null;
    if (cursor) {
      conditions.push(
        or(
          lt(sortKey, cursor.sortKey),
          and(eq(sortKey, cursor.sortKey), lt(entries.id, cursor.id)),
        )!,
      );
    }

    const rows = ctx.db
      .select({
        entry: entries,
        sortKey,
        feedTitle: sql<string>`coalesce(${feeds.customTitle}, ${feeds.title})`,
        categoryId: feeds.categoryId,
      })
      .from(entries)
      .innerJoin(feeds, eq(feeds.id, entries.feedId))
      .where(and(...conditions))
      .orderBy(desc(sortKey), desc(entries.id))
      .limit(q.limit + 1)
      .all();

    const page = rows.slice(0, q.limit);
    const last = page.at(-1);
    return {
      items: page.map(({ entry: e, feedTitle, categoryId }) => ({
        id: e.id,
        feedId: e.feedId,
        feedTitle,
        categoryId,
        title: e.title,
        link: e.link,
        author: e.author,
        publishedAt: e.publishedAt?.toISOString() ?? null,
        fetchedAt: e.fetchedAt.toISOString(),
        summaryText: e.summaryText,
        imageUrl: e.imageUrl,
        state: e.state,
        readLater: e.readLater,
      })),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last.sortKey, last.entry.id) : null,
    };
  });
};
