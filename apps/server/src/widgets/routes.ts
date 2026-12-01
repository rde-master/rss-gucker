import rateLimit from '@fastify/rate-limit';
import { widgetInputSchema } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import { currentUser, requireUser } from '../auth/plugin.js';
import type { AppContext } from '../context.js';
import { recordEvent } from '../events/record.js';
import { sha256 } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { idParamSchema, parse } from '../lib/validate.js';
import { bearerToken, resolveToken } from '../tokens/service.js';
import { createWidget, deleteWidget, listWidgets, updateWidget, widgetCount } from './service.js';

/** Widget-Verwaltung in der Oberfläche (Sitzung). */
export const widgetRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db } = ctx;
  app.addHook('preHandler', requireUser);

  app.get('/', async (request) => listWidgets(db, currentUser(request).id));
  app.post('/', async (request, reply) =>
    reply
      .code(201)
      .send(createWidget(db, currentUser(request).id, parse(widgetInputSchema, request.body))),
  );
  app.put('/:id', async (request) => {
    const { id } = parse(idParamSchema, request.params);
    return updateWidget(db, currentUser(request).id, id, parse(widgetInputSchema, request.body));
  });
  app.delete('/:id', async (request, reply) => {
    const { id } = parse(idParamSchema, request.params);
    deleteWidget(db, currentUser(request).id, id);
    return reply.code(204).send();
  });
  // Vorschau in der Oberfläche
  app.get('/:id/count', async (request) => {
    const { id } = parse(idParamSchema, request.params);
    return widgetCount(db, currentUser(request).id, id);
  });
};

/**
 * Zähler-Endpunkt für Scriptable. Nur mit dem Widget-Token, das ausschließlich
 * diesen Endpunkt lesen darf (das API-Token und Sitzungen gelten hier nicht).
 */
export const widgetPublicRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  await app.register(rateLimit, {
    max: ctx.config.widget.rateLimit,
    timeWindow: 60_000,
    keyGenerator: (request) => {
      const token = bearerToken(request.headers.authorization);
      return token ? `t:${sha256(token)}` : `ip:${request.ip}`;
    },
    errorResponseBuilder: () =>
      new AppError(429, 'Zu viele Anfragen. Bitte kurz warten.', 'rate_limited'),
  });

  app.get('/:id', { logLevel: 'warn' }, async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    const resolved = token ? resolveToken(ctx.db, token, 'widget') : null;
    if (!resolved) {
      reply.header('WWW-Authenticate', 'Bearer realm="rss-gucker-widget"');
      throw new AppError(401, 'Widget-Token fehlt oder ist ungültig', 'unauthorized');
    }
    const { id } = parse(idParamSchema, request.params);
    const result = widgetCount(ctx.db, resolved.userId, id);
    recordEvent(ctx.db, { userId: resolved.userId, type: 'widget.call', meta: { widgetId: id } });
    return reply.header('Cache-Control', 'no-store').send(result);
  });
};
