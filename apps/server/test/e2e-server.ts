/**
 * Startet den Server für die Playwright-Tests. NUR für Tests:
 * - erlaubt Abrufe von 127.0.0.1 (Beispiel-Feeds auf einem lokalen Testserver),
 * - nutzt bei jedem Start eine frische Datenbank.
 * Liegt in test/ und wird nicht ins Image gebaut.
 */
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { FastifyRequest } from 'fastify';
import sharp from 'sharp';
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

// Artikelseiten mit og:image und Bildern für Volltext und Bildspeicher.
const feedHost = `http://127.0.0.1:${Number(process.env.E2E_FEED_PORT ?? 3101)}`;
const picture = await sharp({
  create: { width: 1600, height: 900, channels: 3, background: '#0ea5e9' },
})
  .png()
  .toBuffer();
feeds.route('/bild.png', (_req, res) => {
  res.writeHead(200, { 'content-type': 'image/png' });
  res.end(picture);
});
const absatz = (n: number) =>
  `<p>Absatz ${n} des vollständigen Artikels mit ausreichend Text, damit Readability ihn als Hauptinhalt erkennt und übernimmt.</p>`;
const bilderItems = ['Sonnenfinsternis', 'Raumstation', 'Polarlicht'].map((name, i) => {
  feeds.route(
    `/artikel/${name}`,
    send(
      `<!doctype html><html><head><title>${name}</title><meta property="og:image" content="/bild.png"></head><body><article><h1>${name}</h1>${[1, 2, 3, 4].map(absatz).join('')}<p>Stichwort ${name}stichwort</p></article></body></html>`,
      'text/html; charset=utf-8',
    ),
  );
  return `<item><guid>bild-${i}</guid><title>${name}</title><link>${feedHost}/artikel/${name}</link><pubDate>${new Date(Date.UTC(2026, 10, 30 - i)).toUTCString()}</pubDate><description>Kurzer Anriss zu ${name}</description></item>`;
});
feeds.route(
  '/bilder.xml',
  send(
    `<?xml version="1.0"?><rss version="2.0"><channel><title>Bilderdienst</title><link>${feedHost}/</link>${bilderItems.join('')}</channel></rss>`,
    'application/rss+xml',
  ),
);
feeds.route('/wenige.xml', send(manyItems('Wenige', 4), 'application/rss+xml'));
// Zweite Quelle mit einem Beitrag, der auch in „Wenige“ steht (doppelte Beiträge).
feeds.route(
  '/zweitquelle.xml',
  send(
    `<?xml version="1.0"?><rss version="2.0"><channel><title>Zweitquelle</title><link>https://example.com/zweit</link><item><guid>zweit-1</guid><title>Wenige Eintrag 1</title><link>https://example.com/zweit/1</link><pubDate>${new Date(Date.UTC(2026, 10, 30, 13)).toUTCString()}</pubDate><description>Dieselbe Meldung aus einer zweiten Quelle.</description></item></channel></rss>`,
    'application/rss+xml',
  ),
);

// Nachgebauter Pushover-Dienst: empfängt Nachrichten und zeigt sie unter /pushover-log.
const pushoverLog: Record<string, string>[] = [];
feeds.route('/1/messages.json', (req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const form = Object.fromEntries(new URLSearchParams(body));
    pushoverLog.push(form);
    const ok = form.token !== 'f'.repeat(30); // „ffff…“ simuliert ein ungültiges Token
    res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify(ok ? { status: 1 } : { status: 0, errors: ['application token is invalid'] }),
    );
  });
});
feeds.route('/pushover-log', (_req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(pushoverLog));
});

const config = loadConfig({ ...process.env, SCHEDULER_ENABLED: 'false', COOKIE_SECURE: 'false' });
rmSync(config.dataDir, { recursive: true, force: true });
const database = openDatabase(config.dataDir);
await runMigrations(database, config.dataDir);
await ensureInitialAdmin(database.db, config.admin);

const app = await buildApp({
  config,
  database,
  http: testHttpClient(),
  pushoverBaseUrl: `${feedHost}/1`,
});
// Test „Aktualisierung“: Mit dem Cookie e2e-sw=neu liefert der Server eine geänderte sw.js, als
// wäre eine neue Version eingespielt. Gilt nur für diesen Browserkontext, andere Tests merken nichts.
const wantsNewWorker = (request: FastifyRequest) =>
  request.url.split('?')[0] === '/sw.js' && /(^|;\s*)e2e-sw=neu/.test(request.headers.cookie ?? '');
app.addHook('onRequest', async (request) => {
  if (!wantsNewWorker(request)) return;
  delete request.headers['if-none-match'];
  delete request.headers['if-modified-since'];
});
app.addHook('onSend', async (request, reply, payload) => {
  if (!wantsNewWorker(request) || !(payload instanceof Readable)) return payload;
  const chunks: Buffer[] = [];
  for await (const chunk of payload) chunks.push(Buffer.from(chunk));
  reply.removeHeader('content-length');
  reply.removeHeader('etag');
  return `${Buffer.concat(chunks).toString()}\n// neue Version`;
});
await app.listen({ port: config.port, host: config.host });
// Volltext und Bilder im Hintergrund verarbeiten (der Feed-Scheduler bleibt aus).
app.contentWorker.start();

const shutdown = async () => {
  await app.close();
  await feeds.close();
  database.sqlite.close();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
