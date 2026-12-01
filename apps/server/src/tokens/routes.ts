import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { recordEvent } from '../events/record.js';
import { notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { createToken, revokeToken, tokenOverview } from './service.js';

const kindParam = z.object({ kind: z.enum(['api', 'widget']) });

/** Token-Verwaltung in der Oberfläche (Sitzung). */
export const tokenRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  app.addHook('preHandler', requireUser);

  app.get('/', async (request) => tokenOverview(ctx.db, currentUser(request).id));

  app.post('/:kind', async (request, reply) => {
    const user = currentUser(request);
    const { kind } = parse(kindParam, request.params);
    const created = createToken(ctx.db, user.id, kind);
    recordEvent(ctx.db, { userId: user.id, type: 'token.created', meta: { kind } });
    return reply.code(201).header('Cache-Control', 'no-store').send(created);
  });

  app.delete('/:kind', async (request, reply) => {
    const user = currentUser(request);
    const { kind } = parse(kindParam, request.params);
    if (!revokeToken(ctx.db, user.id, kind)) throw notFound('Token');
    recordEvent(ctx.db, { userId: user.id, type: 'token.revoked', meta: { kind } });
    return reply.code(204).send();
  });
};
