import rateLimit from '@fastify/rate-limit';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { saveAiResult } from '../ai/service.js';
import type { AppContext } from '../context.js';
import { recordEvent } from '../events/record.js';
import { sha256 } from '../lib/crypto.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { idParamSchema, parse } from '../lib/validate.js';
import { bearerToken, resolveToken } from '../tokens/service.js';
import { buildOpenApi } from './openapi.js';
import { aiInputSchema, entryQuery, listEntriesQuery, searchQuery } from './schemas.js';
import {
  getApiEntry,
  listApiCategories,
  listApiEntries,
  listApiFeeds,
  searchApiEntries,
} from './service.js';

declare module 'fastify' {
  interface FastifyRequest {
    apiUserId: number | null;
  }
}

function apiUser(request: FastifyRequest): number {
  if (!request.apiUserId) throw unauthorized('API-Token fehlt oder ist ungültig');
  return request.apiUserId;
}

/** Öffentliche REST-API unter /api/v1: nur Bearer-Token, nur lesend (außer KI-Ergebnissen). */
export const v1Routes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  const { db } = ctx;
  let openApi: ReturnType<typeof buildOpenApi> | undefined;

  // Dokument ohne Anmeldung, damit Werkzeuge es laden können.
  app.get('/openapi.json', async () => (openApi ??= buildOpenApi(ctx.config.version)));

  app.decorateRequest('apiUserId', null);

  await app.register(async (secured) => {
    await secured.register(rateLimit, {
      max: ctx.config.api.rateLimit,
      timeWindow: 60_000,
      keyGenerator: (request) => {
        const token = bearerToken(request.headers.authorization);
        return token ? `t:${sha256(token)}` : `ip:${request.ip}`;
      },
      errorResponseBuilder: () =>
        new AppError(429, 'Zu viele Anfragen. Bitte kurz warten.', 'rate_limited'),
    });

    secured.addHook('onRequest', async (request, reply) => {
      const token = bearerToken(request.headers.authorization);
      const resolved = token ? resolveToken(db, token, 'api') : null;
      if (!resolved) {
        reply.header('WWW-Authenticate', 'Bearer realm="rss-gucker"');
        throw unauthorized('API-Token fehlt oder ist ungültig');
      }
      request.apiUserId = resolved.userId;
    });

    secured.addHook('onResponse', async (request, reply) => {
      if (!request.apiUserId) return;
      recordEvent(db, {
        userId: request.apiUserId,
        type: 'api.call',
        meta: {
          route: request.routeOptions.url ?? request.url,
          method: request.method,
          status: reply.statusCode,
        },
      });
    });

    secured.get('/entries', async (request) =>
      listApiEntries(db, apiUser(request), parse(listEntriesQuery, request.query)),
    );

    secured.get('/entries/:id', async (request) => {
      const { id } = parse(idParamSchema, request.params);
      const { html } = parse(entryQuery, request.query);
      return getApiEntry(db, apiUser(request), id, { content: true, html });
    });

    secured.put('/entries/:id/ai', async (request) => {
      const userId = apiUser(request);
      const { id } = parse(idParamSchema, request.params);
      const result = saveAiResult(db, userId, id, parse(aiInputSchema, request.body));
      recordEvent(db, {
        userId,
        type: 'ai.saved',
        entryId: id,
        meta: { via: 'api', model: result.model },
      });
      ctx.notifier.collectAi(userId, id, result.relevance);
      return result;
    });

    secured.get('/search', async (request) =>
      searchApiEntries(ctx.database, apiUser(request), parse(searchQuery, request.query)),
    );
    secured.get('/feeds', async (request) => listApiFeeds(db, apiUser(request)));
    secured.get('/categories', async (request) => listApiCategories(db, apiUser(request)));

    // Alle übrigen Schreibzugriffe ablehnen.
    secured.route({
      method: ['POST', 'PUT', 'PATCH', 'DELETE'],
      url: '/*',
      handler: async () => {
        throw new AppError(
          405,
          'Die API erlaubt nur Lesezugriffe und das Ablegen von KI-Ergebnissen',
          'read_only',
        );
      },
    });
  });
};
