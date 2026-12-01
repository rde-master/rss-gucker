import { searchQuerySchema } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { recordEvent } from '../events/record.js';
import { parse } from '../lib/validate.js';
import { searchEntries } from './service.js';

export const searchRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.addHook('preHandler', requireUser);

  app.get('/', async (request) => {
    const user = currentUser(request);
    const q = parse(searchQuerySchema, request.query);
    const result = searchEntries(ctx.database, user.id, q);
    if (q.offset === 0)
      recordEvent(ctx.db, { userId: user.id, type: 'search.performed', value: result.total });
    return result;
  });
};
