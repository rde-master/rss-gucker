import {
  entryStates,
  entryViews,
  markAllReadRequestSchema,
  markSeenRequestSchema,
  readLaterRequestSchema,
} from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { recordEvent } from '../events/record.js';
import { idParamSchema, parse } from '../lib/validate.js';
import {
  countUnread,
  entryImages,
  getEntry,
  listEntries,
  markAllRead,
  markRead,
  markSeen,
  markUnread,
  setReadLater,
} from './service.js';

const querySchema = z.object({
  feedId: z.coerce.number().int().positive().optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  state: z.enum(entryStates).optional(),
  readLater: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  filtered: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sort: z.enum(['published', 'seen', 'read', 'later']).default('published'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(100).optional(),
  /** Ansicht, aus der die Liste geladen wird (nur für die Statistik). */
  view: z.enum(entryViews).optional(),
});

const imagesQuerySchema = z.object({
  ids: z
    .string()
    .max(2000)
    .transform((v) => [...new Set(v.split(',').map(Number))])
    .pipe(z.array(z.number().int().positive()).min(1).max(200)),
});

export const entryRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db } = ctx;
  app.addHook('preHandler', requireUser);

  app.get('/', async (request) => {
    const user = currentUser(request);
    const q = parse(querySchema, request.query);
    if (q.view && !q.cursor) {
      recordEvent(db, { userId: user.id, type: 'view.opened', meta: { view: q.view } });
    }
    return listEntries(db, user.id, q);
  });

  app.get('/images', async (request) => {
    const { ids } = parse(imagesQuerySchema, request.query);
    return { items: entryImages(db, currentUser(request).id, ids) };
  });

  app.get('/counts', async (request) => countUnread(db, currentUser(request).id));

  app.post('/seen', async (request) => {
    const user = currentUser(request);
    const { ids } = parse(markSeenRequestSchema, request.body);
    const byFeed = markSeen(db, user.id, [...new Set(ids)]);
    let updated = 0;
    for (const [feedId, n] of byFeed) {
      updated += n;
      recordEvent(db, { userId: user.id, type: 'entry.seen', feedId, value: n });
    }
    return { updated };
  });

  app.post('/mark-all-read', async (request) => {
    const user = currentUser(request);
    const input = parse(markAllReadRequestSchema, request.body);
    const updated = markAllRead(db, user.id, input);
    if (updated > 0) {
      recordEvent(db, {
        userId: user.id,
        type: 'entry.mark_all_read',
        value: updated,
        ...(input.categoryId ? { meta: { categoryId: input.categoryId } } : {}),
      });
    }
    return { updated };
  });

  app.get('/:id', async (request) => {
    const { id } = parse(idParamSchema, request.params);
    return getEntry(db, currentUser(request).id, id);
  });

  app.post('/:id/read', async (request) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    const changed = markRead(db, user.id, id);
    const entry = getEntry(db, user.id, id);
    if (changed)
      recordEvent(db, { userId: user.id, type: 'entry.read', entryId: id, feedId: entry.feedId });
    return entry;
  });

  app.post('/:id/unread', async (request) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    const changed = markUnread(db, user.id, id);
    const entry = getEntry(db, user.id, id);
    if (changed)
      recordEvent(db, { userId: user.id, type: 'entry.unread', entryId: id, feedId: entry.feedId });
    return entry;
  });

  app.post('/:id/read-later', async (request) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    const { value } = parse(readLaterRequestSchema, request.body);
    const changed = setReadLater(db, user.id, id, value);
    const entry = getEntry(db, user.id, id);
    if (changed) {
      recordEvent(db, {
        userId: user.id,
        type: 'entry.read_later',
        entryId: id,
        feedId: entry.feedId,
        value: value ? 1 : 0,
      });
    }
    return entry;
  });

  app.post('/:id/external', async (request, reply) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    const entry = getEntry(db, user.id, id);
    recordEvent(db, {
      userId: user.id,
      type: 'entry.external_open',
      entryId: id,
      feedId: entry.feedId,
    });
    return reply.code(204).send();
  });
};
