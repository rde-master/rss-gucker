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

/** Feed mit vielen Einträgen (absteigend datiert) zum Testen des Scrollens. */
function manyItems(name: string, count: number): string {
  const base = Date.UTC(2026, 10, 30, 12, 0, 0);
  const items = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const date = new Date(base - i * 3_600_000).toUTCString();
    return `<item><guid>${name}-${n}</guid><title>${name} Eintrag ${n}</title><link>https://example.com/${name}/${n}</link><pubDate>${date}</pubDate><description>&lt;p&gt;Text zu ${name} ${n}. ${'Etwas Fülltext für eine realistische Höhe. '.repeat(3)}&lt;/p&gt;</description></item>`;
  }).join('');
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${name}</title><link>https://example.com/${name}</link>${items}</channel></rss>`;
}
feeds.route('/viele.xml', send(manyItems('Viele', 40), 'application/rss+xml'));
feeds.route('/wenige.xml', send(manyItems('Wenige', 4), 'application/rss+xml'));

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
