import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { healthResponseSchema } from '@rss-gucker/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { makeTempDir } from './helpers.js';

describe('server', () => {
  let temp: ReturnType<typeof makeTempDir>;
  let database: DatabaseHandle;

  beforeEach(async () => {
    temp = makeTempDir();
    database = openDatabase(temp.dir);
    await runMigrations(database, temp.dir);
  });

  afterEach(() => {
    database.sqlite.close();
    temp.cleanup();
  });

  async function app(webDistDir?: string) {
    const config = loadConfig({
      DATA_DIR: temp.dir,
      LOG_LEVEL: 'silent',
      SCHEDULER_ENABLED: 'false',
      APP_VERSION: '1.2.3',
      ...(webDistDir ? { WEB_DIST_DIR: webDistDir } : { WEB_DIST_DIR: join(temp.dir, 'none') }),
    });
    return buildApp({ config, database });
  }

  it('GET /api/health reports ok with version', async () => {
    const server = await app();
    const res = await server.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = healthResponseSchema.parse(res.json());
    expect(body.version).toBe('1.2.3');
    await server.close();
  });

  it('GET /api/health returns 503 when the database is closed', async () => {
    const server = await app();
    database.sqlite.close();
    const res = await server.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(503);
    await server.close();
    database = openDatabase(temp.dir);
  });

  it('sets a strict content security policy', async () => {
    const server = await app();
    const res = await server.inject({ method: 'GET', url: '/api/health' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    await server.close();
  });

  it('returns JSON 404 for unknown API routes', async () => {
    const server = await app();
    const res = await server.inject({ method: 'GET', url: '/api/unknown' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Nicht gefunden' });
    await server.close();
  });

  it('serves the web app with SPA fallback', async () => {
    const web = join(temp.dir, 'web');
    mkdirSync(web);
    writeFileSync(join(web, 'index.html'), '<!doctype html><title>RSS Gucker</title>');
    const server = await app(web);
    const res = await server.inject({ method: 'GET', url: '/einstellungen' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('RSS Gucker');
    const head = await server.inject({ method: 'HEAD', url: '/' });
    expect(head.statusCode).toBe(200);
    const asset = await server.inject({ method: 'GET', url: '/assets/index-alt.js' });
    expect(asset.statusCode).toBe(404);
    expect((await server.inject({ method: 'GET', url: '/favicon-fehlt.png' })).statusCode).toBe(
      404,
    );
    await server.close();
  });
});
