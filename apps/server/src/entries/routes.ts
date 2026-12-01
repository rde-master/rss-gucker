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
  sort: z.enum(['published', 'seen', 'read', 'later']).default('published'),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(100).optional(),
  /** Ansicht, aus der die Liste geladen wird (nur für die Statistik). */
  view: z.enum(entryViews).optional(),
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

  app.get('/counts', async (request) => countUnread(db, currentUser(request).id));

  app.post('/seen', async (request) => {
    const user = currentUser(request);
    const { ids } = parse(markSeenRequestSchema, request.body);
    const updated = markSeen(db, user.id, [...new Set(ids)]);
    if (updated > 0) recordEvent(db, { userId: user.id, type: 'entry.seen', value: updated });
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
    if (markRead(db, user.id, id))
      recordEvent(db, { userId: user.id, type: 'entry.read', entryId: id });
    return getEntry(db, user.id, id);
  });

  app.post('/:id/unread', async (request) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    if (markUnread(db, user.id, id))
      recordEvent(db, { userId: user.id, type: 'entry.unread', entryId: id });
    return getEntry(db, user.id, id);
  });

  app.post('/:id/read-later', async (request) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    const { value } = parse(readLaterRequestSchema, request.body);
    if (setReadLater(db, user.id, id, value)) {
      recordEvent(db, {
        userId: user.id,
        type: 'entry.read_later',
        entryId: id,
        value: value ? 1 : 0,
      });
    }
    return getEntry(db, user.id, id);
  });

  app.post('/:id/external', async (request, reply) => {
    const user = currentUser(request);
    const { id } = parse(idParamSchema, request.params);
    getEntry(db, user.id, id);
    recordEvent(db, { userId: user.id, type: 'entry.external_open', entryId: id });
    return reply.code(204).send();
  });
};
