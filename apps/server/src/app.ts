import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import type { ApiErrorBody } from '@rss-gucker/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { auth } from './auth/plugin.js';
import { authRoutes } from './auth/routes.js';
import { categoryRoutes } from './categories/routes.js';
import { ContentWorker } from './content/worker.js';
import type { AppConfig } from './config.js';
import type { AppContext } from './context.js';
import type { DatabaseHandle } from './db/client.js';
import { entryRoutes } from './entries/routes.js';
import { feedRoutes } from './feeds/routes.js';
import { Scheduler } from './feeds/scheduler.js';
import { FeedService } from './feeds/service.js';
import { imageRoutes } from './images/routes.js';
import { ImageStore } from './images/store.js';
import { AppError } from './lib/errors.js';
import { ValidationError } from './lib/validate.js';
import { HttpClient } from './net/http-client.js';
import { Notifier } from './notify/notifier.js';
import { PushoverClient } from './notify/pushover.js';
import { notifyRoutes } from './notify/routes.js';
import { widgetPublicRoutes, widgetRoutes } from './widgets/routes.js';
import { runCleanup } from './retention/cleanup.js';
import { runRollup } from './stats/rollup.js';
import { statsRoutes } from './stats/routes.js';
import { healthRoutes } from './routes/health.js';
import { mcpRoutes } from './mcp/routes.js';
import { searchRoutes } from './search/routes.js';
import { tokenRoutes } from './tokens/routes.js';
import { v1Routes } from './v1/routes.js';
import { settingsRoutes } from './settings/routes.js';
import { userRoutes } from './users/routes.js';

const DEFAULT_WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));

export interface BuildAppOptions {
  config: AppConfig;
  database: DatabaseHandle;
  /** Eigener HTTP-Client (Tests); Standard: abgesicherter Client nur für öffentliche Adressen. */
  http?: HttpClient;
  /** Andere Pushover-Adresse – nur für Tests. */
  pushoverBaseUrl?: string;
  /** Eigener Ausgang für die Protokolle – nur für Tests. */
  logStream?: NodeJS.WritableStream;
}

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
    scheduler: Scheduler;
    contentWorker: ContentWorker;
  }
}

export async function buildApp({
  config,
  database,
  http,
  pushoverBaseUrl,
  logStream,
}: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      ...(logStream ? { stream: logStream } : {}),
    },
    trustProxy: config.trustProxy.length > 0 ? config.trustProxy : false,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  const httpClient =
    http ??
    new HttpClient({
      timeoutMs: config.fetch.timeoutMs,
      maxBytes: config.fetch.maxBytes,
      userAgent: `RSS-Gucker/${config.version} (+https://github.com/rde-master/rss-gucker)`,
    });
  const notifier = new Notifier(
    database.db,
    new PushoverClient(httpClient, pushoverBaseUrl),
    app.log,
    config.publicUrl,
  );
  const onNewEntries = notifier.collectNewEntries.bind(notifier);
  const ctx: AppContext = {
    config,
    database,
    db: database.db,
    http: httpClient,
    feeds: new FeedService(database.db, httpClient, onNewEntries, () => notifier.flush()),
    images: new ImageStore(database.db, httpClient, config.dataDir),
    notifier,
  };
  app.decorate('ctx', ctx);

  const scheduler = new Scheduler(
    ctx.db,
    httpClient,
    app.log,
    config.fetch.concurrency,
    async () => {
      const days = runRollup(database.sqlite);
      if (days > 0) app.log.info({ days }, 'Statistik verdichtet');
      const result = await runCleanup(ctx.db, ctx.images);
      if (result.entriesDeleted || result.imagesDeleted || result.orphanFilesDeleted) {
        app.log.info(result, 'Bereinigung ausgeführt');
      }
    },
    { onNewEntries, afterTick: () => notifier.flush() },
  );
  const contentWorker = new ContentWorker(ctx.db, httpClient, ctx.images, app.log);
  app.decorate('scheduler', scheduler);
  app.decorate('contentWorker', contentWorker);
  if (config.schedulerEnabled) {
    app.addHook('onReady', async () => {
      scheduler.start();
      contentWorker.start();
      notifier.start();
    });
  }
  app.addHook('onClose', async () => {
    await scheduler.stop();
    await contentWorker.stop();
    await notifier.stop();
    if (!http) await httpClient.close();
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      const body: ApiErrorBody = {
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      };
      if (error instanceof ValidationError) body.details = error.details;
      return reply.code(error.statusCode).send(body);
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'Ungültige Anfrage', code: 'bad_request' });
    }
    request.log.error({ err: error }, 'Unerwarteter Fehler');
    return reply.code(500).send({ error: 'Interner Fehler', code: 'internal' });
  });

  await app.register(cookie);
  await app.register(auth, { ctx });
  await app.register(healthRoutes, { prefix: '/api', database, version: config.version });
  await app.register(authRoutes, { prefix: '/api/auth', ctx });
  await app.register(userRoutes, { prefix: '/api/admin/users', ctx });
  await app.register(settingsRoutes, { prefix: '/api/settings', ctx });
  await app.register(categoryRoutes, { prefix: '/api/categories', ctx });
  await app.register(feedRoutes, { prefix: '/api/feeds', ctx });
  await app.register(entryRoutes, { prefix: '/api/entries', ctx });
  await app.register(searchRoutes, { prefix: '/api/search', ctx });
  await app.register(imageRoutes, { prefix: '/api/images', ctx });
  await app.register(tokenRoutes, { prefix: '/api/tokens', ctx });
  await app.register(v1Routes, { prefix: '/api/v1', ctx });
  await app.register(mcpRoutes, { ctx });
  await app.register(notifyRoutes, { prefix: '/api/notifications', ctx });
  await app.register(widgetRoutes, { prefix: '/api/widgets', ctx });
  await app.register(widgetPublicRoutes, { prefix: '/api/widget', ctx });
  await app.register(statsRoutes, { prefix: '/api/stats', ctx });

  const webDist = config.webDistDir ? resolve(config.webDistDir) : DEFAULT_WEB_DIST;
  const hasWeb = existsSync(join(webDist, 'index.html'));
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: webDist,
      index: false,
      wildcard: false,
      setHeaders(res, path) {
        if (path.includes('/assets/')) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.header('Cache-Control', 'no-cache');
        }
      },
    });
  } else {
    app.log.warn({ webDist }, 'Web-App nicht gefunden, es wird nur die API ausgeliefert');
  }

  app.setNotFoundHandler((request, reply) => {
    const isApi = request.url.startsWith('/api') || request.url.startsWith('/mcp');
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    // Fehlende Dateien (z. B. veraltete Assets) bekommen 404 statt der App-Seite.
    const path = request.url.split('?')[0] ?? '';
    const looksLikeFile = path.startsWith('/assets/') || /\.[a-z0-9]{1,8}$/i.test(path);
    if (!isApi && hasWeb && isRead && !looksLikeFile) {
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
    }
    return reply.code(404).send({ error: 'Nicht gefunden' });
  });

  return app;
}
