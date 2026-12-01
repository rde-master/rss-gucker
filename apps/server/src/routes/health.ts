import type { HealthResponse } from '@rss-gucker/shared';
import type { FastifyPluginAsync } from 'fastify';
import type { DatabaseHandle } from '../db/client.js';

interface HealthOptions {
  database: DatabaseHandle;
  version: string;
}

export const healthRoutes: FastifyPluginAsync<HealthOptions> = async (app, opts) => {
  // Der Healthcheck läuft alle 30 s; Anfragen nicht einzeln protokollieren.
  app.get('/health', { logLevel: 'warn' }, async (_request, reply) => {
    try {
      opts.database.sqlite.prepare('SELECT 1').get();
    } catch (error) {
      app.log.error({ err: error }, 'Datenbank nicht erreichbar');
      return reply.code(503).send({ status: 'error', database: 'error' });
    }
    const body: HealthResponse = { status: 'ok', version: opts.version, database: 'ok' };
    return body;
  });
};
