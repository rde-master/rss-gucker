/**
 * Startet den Server für die Playwright-Tests. NUR für Tests:
 * - erlaubt Abrufe von 127.0.0.1 (Beispiel-Feeds auf einem lokalen Testserver),
 * - nutzt bei jedem Start eine frische Datenbank.
 * Liegt in test/ und wird nicht ins Image gebaut.
 */
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { ensureInitialAdmin } from '../src/users/service.js';
import { testHttpClient } from './helpers.js';
import { send, startTestServer } from './test-server.js';

const fixtures = join(import.meta.dirname, 'fixtures');
const fixture = (name: string) => readFileSync(join(fixtures, name), 'utf8');

const feeds = await startTestServer(Number(process.env.E2E_FEED_PORT ?? 3101));
feeds.route('/rss.xml', send(fixture('rss2.xml'), 'application/rss+xml'));
feeds.route('/atom.xml', send(fixture('atom.xml'), 'application/atom+xml'));
feeds.route(
  '/blog',
  send(
    '<html><head><title>Blog</title><link rel="alternate" type="application/rss+xml" href="/rss.xml"><link rel="alternate" type="application/atom+xml" href="/atom.xml"></head><body></body></html>',
    'text/html',
  ),
);

const config = loadConfig({ ...process.env, SCHEDULER_ENABLED: 'false', COOKIE_SECURE: 'false' });
rmSync(config.dataDir, { recursive: true, force: true });
const database = openDatabase(config.dataDir);
await runMigrations(database, config.dataDir);
await ensureInitialAdmin(database.db, config.admin);

const app = await buildApp({ config, database, http: testHttpClient() });
await app.listen({ port: config.port, host: config.host });

const shutdown = async () => {
  await app.close();
  await feeds.close();
  database.sqlite.close();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
