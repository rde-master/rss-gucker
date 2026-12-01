import rateLimit from '@fastify/rate-limit';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { FastifyPluginAsync } from 'fastify';
import type { AppContext } from '../context.js';
import { sha256 } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';
import { bearerToken, resolveToken } from '../tokens/service.js';
import { createMcpServer } from './server.js';

/** MCP-Endpunkt (Streamable HTTP, zustandslos) mit demselben API-Token wie /api/v1. */
export const mcpRoutes: FastifyPluginAsync<{ ctx: AppContext }> = async (app, { ctx }) => {
  await app.register(rateLimit, {
    max: ctx.config.mcp.rateLimit,
    timeWindow: 60_000,
    keyGenerator: (request) => {
      const token = bearerToken(request.headers.authorization);
      return token ? `t:${sha256(token)}` : `ip:${request.ip}`;
    },
    errorResponseBuilder: () =>
      new AppError(429, 'Zu viele Anfragen. Bitte kurz warten.', 'rate_limited'),
  });

  app.post('/mcp', async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    const resolved = token ? resolveToken(ctx.db, token, 'api') : null;
    if (!resolved) {
      reply.header('WWW-Authenticate', 'Bearer realm="rss-gucker"');
      throw new AppError(401, 'API-Token fehlt oder ist ungültig', 'unauthorized');
    }

    const server = createMcpServer(ctx, resolved.userId);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    reply.hijack();
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request.raw, reply.raw, request.body);
  });

  // Zustandsloser Betrieb: kein SSE-Kanal und keine Sitzungen.
  const notAllowed = async () => {
    throw new AppError(
      405,
      'Nur POST wird unterstützt (zustandsloser MCP-Server)',
      'method_not_allowed',
    );
  };
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
};
