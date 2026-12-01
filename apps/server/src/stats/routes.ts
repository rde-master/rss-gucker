import { statsQuerySchema } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireAdmin, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { parse } from '../lib/validate.js';
import { resolveRange, systemStats, userStats } from './service.js';

export const statsRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.get('/', { preHandler: requireUser }, async (request) => {
    const q = parse(statsQuerySchema, request.query);
    return userStats(
      ctx.database,
      currentUser(request).id,
      resolveRange(ctx.database, q.from, q.to),
    );
  });

  app.get('/system', { preHandler: requireAdmin }, async (request) => {
    const q = parse(statsQuerySchema, request.query);
    return systemStats(ctx.database, resolveRange(ctx.database, q.from, q.to));
  });
};
