/* eslint-disable no-console -- Kommandozeilenwerkzeug, gibt Messwerte aus */
/**
 * Lasttest (PLAN.md Phase 8): mehrere Nutzer mit je 50 Feeds.
 * Aufruf: pnpm --filter @rss-gucker/server loadtest [nutzer] [feeds] [einträge je feed]
 * Nutzt eine temporäre Datenbank und einen lokalen Feed-Server; misst Abruf und Abfragen.
 */
import { performance } from 'node:perf_hooks';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { openDatabase } from '../../src/db/client.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runRollup } from '../../src/stats/rollup.js';
import { createUser, ensureInitialAdmin } from '../../src/users/service.js';
import { makeTempDir, testHttpClient } from '../helpers.js';
import { startTestServer } from '../test-server.js';

const [USERS = 5, FEEDS = 50, ITEMS = 100] = process.argv.slice(2).map(Number);
const words =
  'Regierung Wetter Fußball Forschung Klima Wirtschaft Technik Kultur Gesundheit Verkehr Energie Bildung'.split(
    ' ',
  );
const DAY = 86_400_000;

function feedXml(f: number, round: number): string {
  const items = Array.from({ length: ITEMS }, (_, i) => {
    const n = i + round * 5; // jede Runde 5 neue Einträge
    const w = words[(f + n) % words.length];
    return `<item><guid>f${f}-${n}</guid><title>${w} Meldung ${n} aus Feed ${f}</title><link>https://example.invalid/${f}/${n}</link><pubDate>${new Date(Date.now() - n * 3_600_000).toUTCString()}</pubDate><description>&lt;p&gt;${`${w} und weitere Themen im Überblick. `.repeat(8)}&lt;/p&gt;</description></item>`;
  }).join('');
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed ${f}</title><link>https://example.invalid/${f}</link>${items}</channel></rss>`;
}

const results: [string, number, string?][] = [];
async function measure<T>(
  label: string,
  fn: () => Promise<T> | T,
  note?: (r: T) => string,
): Promise<T> {
  const start = performance.now();
  const r = await fn();
  results.push([label, performance.now() - start, note?.(r)]);
  return r;
}

const temp = makeTempDir();
const server = await startTestServer();
let round = 0;
for (let f = 0; f < FEEDS; f++)
  server.route(`/feed/${f}.xml`, (_q, res) => {
    res.writeHead(200, { 'content-type': 'application/rss+xml' });
    res.end(feedXml(f, round));
  });

const config = loadConfig({
  DATA_DIR: temp.dir,
  LOG_LEVEL: 'silent',
  SCHEDULER_ENABLED: 'false',
  LOGIN_IP_LIMIT: '10000',
  API_RATE_LIMIT: '100000',
});
const database = openDatabase(temp.dir);
await runMigrations(database, temp.dir);
await ensureInitialAdmin(database.db, { username: 'admin', password: 'admin-passwort-1' });
const app = await buildApp({ config, database, http: testHttpClient() });
const csrf = { 'x-requested-with': 'rss-gucker' };

const cookies: string[] = [];
for (let u = 0; u < USERS; u++) {
  const name = `last${u}`;
  await createUser(database.db, { username: name, password: 'last-passwort-12', role: 'user' });
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: csrf,
    payload: { username: name, password: 'last-passwort-12' },
  });
  cookies.push(`rssg_session=${res.cookies.find((c) => c.name === 'rssg_session')!.value}`);
}
const get = (u: number, url: string) =>
  app.inject({ method: 'GET', url, headers: { cookie: cookies[u]! } });

await measure(
  `Feeds anlegen (${USERS}×${FEEDS}, Erstimport)`,
  async () => {
    for (let u = 0; u < USERS; u++) {
      const categoryId = (await get(u, '/api/categories')).json()[0].id;
      for (let f = 0; f < FEEDS; f++) {
        const r = await app.inject({
          method: 'POST',
          url: '/api/feeds',
          headers: { ...csrf, cookie: cookies[u]! },
          payload: { url: `${server.url}/feed/${f}.xml`, categoryId },
        });
        if (r.statusCode !== 201) throw new Error(r.body);
      }
    }
  },
  () =>
    `${(database.sqlite.prepare('SELECT count(*) n FROM entries').get() as { n: number }).n} Einträge`,
);

// Einen Monat Nutzung simulieren (Ereignisse wie im Betrieb)
await measure(
  'Ereignisse für 30 Tage erzeugen',
  () => {
    const ins = database.sqlite.prepare(
      'INSERT INTO events (user_id, type, feed_id, value, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const feedIds = database.sqlite.prepare('SELECT id, user_id FROM feeds').all() as {
      id: number;
      user_id: number;
    }[];
    let n = 0;
    database.sqlite.transaction(() => {
      for (let d = 1; d <= 30; d++) {
        for (const f of feedIds) {
          for (let r = 0; r < 48; r++) {
            ins.run(
              f.user_id,
              'feed.fetch',
              f.id,
              r % 10 === 0 ? 3 : 0,
              JSON.stringify({ ok: true, status: 200, durationMs: 120 }),
              Date.now() - d * DAY + r * 1_800_000,
            );
            n++;
          }
          ins.run(f.user_id, 'entry.seen', f.id, 6, null, Date.now() - d * DAY + 8 * 3_600_000);
          ins.run(f.user_id, 'entry.read', f.id, null, null, Date.now() - d * DAY + 20 * 3_600_000);
          n += 2;
        }
      }
    })();
    return n;
  },
  (n) => `${n.toLocaleString('de-DE')} Ereignisse`,
);

round = 1;
database.sqlite.prepare('UPDATE feeds SET next_fetch_at = 0').run();
await measure(
  'Abruflauf aller fälligen Feeds',
  async () => {
    let done = 0;
    for (let i; (i = await app.scheduler.tick()) > 0;) done += i;
    return done;
  },
  (n) => `${n} Feeds, Parallelität ${config.fetch.concurrency}`,
);

const timings: [string, string][] = [
  ['Übersicht (erste Seite)', '/api/entries?state=unread&sort=published&limit=60'],
  ['Zähler ungelesen', '/api/entries/counts'],
  ['Feed-Liste (mit Gesundheit)', '/api/feeds'],
  ['Kategorien', '/api/categories'],
  ['Suche', '/api/search?q=klima+themen'],
  ['Statistik 30 Tage (live)', '/api/stats'],
];
for (const [label, url] of timings) {
  await measure(label, async () => {
    const r = await get(0, url);
    if (r.statusCode !== 200) throw new Error(`${url}: ${r.statusCode} ${r.body}`);
  });
}
await measure(
  'Verdichtung (Rollup)',
  () => runRollup(database.sqlite),
  (d) => `${d} Tage`,
);
await measure(
  'Statistik 30 Tage (verdichtet)',
  async () => (await get(0, '/api/stats')).statusCode,
);
await measure('Systemwerte (Admin)', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: csrf,
    payload: { username: 'admin', password: 'admin-passwort-1' },
  });
  const cookie = `rssg_session=${res.cookies.find((c) => c.name === 'rssg_session')!.value}`;
  return (await app.inject({ method: 'GET', url: '/api/stats/system', headers: { cookie } }))
    .statusCode;
});

console.log(`\nLasttest: ${USERS} Nutzer × ${FEEDS} Feeds × ${ITEMS} Einträge\n`);
for (const [label, ms, note] of results)
  console.log(`${label.padEnd(42)} ${ms.toFixed(0).padStart(7)} ms  ${note ?? ''}`);

await app.close();
await server.close();
database.sqlite.close();
temp.cleanup();
