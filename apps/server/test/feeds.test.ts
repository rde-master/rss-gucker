import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { entries, feeds, users } from '../src/db/schema.js';
import { publicOnlyPolicy } from '../src/net/address-policy.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { testHttpClient } from './helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

function rss(items: { guid: string; title: string }[]): string {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Wechsel-Feed</title><link>https://w.example/</link>${items
    .map(
      (i) =>
        `<item><guid>${i.guid}</guid><title>${i.title}</title><link>https://w.example/${i.guid}</link></item>`,
    )
    .join('')}</channel></rss>`;
}

describe('feeds', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let categoryId: number;
  let changing: { guid: string; title: string }[];
  let changingStatus: number;

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/rss.xml', send(fixture('rss2.xml'), 'application/rss+xml'));
    server.route('/atom.xml', send(fixture('atom.xml'), 'application/atom+xml'));
    server.route(
      '/seite',
      send(
        `<html><head>
        <link rel="alternate" type="application/rss+xml" title="RSS" href="/rss.xml">
        <link rel="alternate" type="application/atom+xml" href="atom.xml">
        <link rel="alternate" type="application/rss+xml" href="/kaputt.xml">
        <link rel="stylesheet" href="/style.css">
      </head><body>Hallo</body></html>`,
        'text/html',
      ),
    );
    server.route('/ohne-links', send('<html><head></head><body>Nichts</body></html>', 'text/html'));
    server.route('/ohne-links-site/feed', send(fixture('feed.json'), 'application/feed+json'));
    server.route('/etag.xml', (req, res) => {
      if (req.headers['if-none-match'] === '"v1"') {
        res.statusCode = 304;
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/xml', etag: '"v1"' });
      res.end(rss([{ guid: 'e1', title: 'Eins' }]));
    });
    server.route('/wechsel.xml', (_req, res) => {
      res.writeHead(changingStatus, {
        'content-type': 'application/xml',
        ...(changingStatus === 503 ? { 'retry-after': '7200' } : {}),
      });
      res.end(rss(changing));
    });
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(async () => {
    changing = [{ guid: 'a', title: 'A' }];
    changingStatus = 200;
    t = await createTestApp();
    cookie = await t.login(ADMIN.username, ADMIN.password);
    categoryId = (await t.request({ method: 'GET', url: '/api/categories', cookie })).json()[0].id;
  });

  afterEach(async () => {
    await t.close();
  });

  const api = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
    c = cookie,
  ) => t.request({ method, url, cookie: c, ...(payload ? { payload } : {}) });

  const addFeed = (path: string, extra: object = {}) =>
    api('POST', '/api/feeds', { url: `${server.url}${path}`, categoryId, ...extra });

  describe('discovery', () => {
    it('returns the feed itself for a feed url', async () => {
      const res = await api('POST', '/api/feeds/discover', { url: `${server.url}/rss.xml` });
      expect(res.json()).toEqual([
        { url: `${server.url}/rss.xml`, title: 'Beispiel-Blog', format: 'rss', itemCount: 3 },
      ]);
    });

    it('finds and verifies feeds from link tags', async () => {
      const res = await api('POST', '/api/feeds/discover', { url: `${server.url}/seite` });
      expect(res.json().map((c: { url: string }) => c.url)).toEqual([
        `${server.url}/rss.xml`,
        `${server.url}/atom.xml`,
      ]);
    });

    it('falls back to common paths', async () => {
      server.route('/feed', send(fixture('feed.json'), 'application/feed+json'));
      const res = await api('POST', '/api/feeds/discover', { url: `${server.url}/ohne-links` });
      expect(res.json()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            url: `${server.url}/feed`,
            format: 'json',
            title: 'JSON-Feed',
          }),
        ]),
      );
    });

    it('rejects private addresses with the production policy', async () => {
      const strict = await createTestApp({}, testHttpClient(publicOnlyPolicy));
      try {
        const c = await strict.login(ADMIN.username, ADMIN.password);
        for (const url of [
          `${server.url}/rss.xml`,
          'http://localhost/feed',
          'http://192.168.1.1/',
          'http://[::1]/',
        ]) {
          const res = await strict.request({
            method: 'POST',
            url: '/api/feeds/discover',
            cookie: c,
            payload: { url },
          });
          expect(res.statusCode, url).toBe(400);
          expect(res.json().code, url).toBe('blocked');
        }
        const create = await strict.request({
          method: 'POST',
          url: '/api/feeds',
          cookie: c,
          payload: { url: 'http://10.1.2.3/feed', categoryId: 1 },
        });
        expect(create.statusCode).toBe(400);
        expect(create.json().error).toMatch(/nicht erlaubt/);
      } finally {
        await strict.close();
      }
    });
  });

  describe('create and manage', () => {
    it('creates a feed and stores its entries', async () => {
      const res = await addFeed('/rss.xml');
      expect(res.statusCode).toBe(201);
      const feed = res.json();
      expect(feed).toMatchObject({
        title: 'Beispiel-Blog',
        categoryId,
        intervalMinutes: null,
        effectiveIntervalMinutes: 30,
        entryCount: 3,
        errorCount: 0,
      });
      expect(new Date(feed.nextFetchAt).getTime() - Date.now()).toBeGreaterThan(29 * 60_000);

      const list = (await api('GET', '/api/entries')).json();
      expect(list.items).toHaveLength(3);
      // Einträge ohne Datum zählen mit dem Abrufzeitpunkt und stehen deshalb oben.
      expect(list.items[0].title).toMatch(/^Ein Eintrag ganz ohne Titel/);
      expect(list.items[1]).toMatchObject({
        title: 'Größer & schöner',
        feedTitle: 'Beispiel-Blog',
        state: 'unread',
      });
    });

    it('rejects duplicates, invalid feeds and foreign categories', async () => {
      await addFeed('/rss.xml');
      expect((await addFeed('/rss.xml')).statusCode).toBe(409);
      const html = await addFeed('/seite');
      expect(html.statusCode).toBe(400);
      expect(html.json().error).toMatch(/Kein gültiger/);
      expect(
        (await api('POST', '/api/feeds', { url: `${server.url}/atom.xml`, categoryId: 999 }))
          .statusCode,
      ).toBe(400);
    });

    it('updates title, category, interval, notify and paused', async () => {
      const id = (await addFeed('/rss.xml')).json().id;
      const cat = (
        await api('POST', '/api/categories', { name: 'Technik', color: '#0EA5E9' })
      ).json();
      expect(cat.color).toBe('#0ea5e9');
      const res = await api('PATCH', `/api/feeds/${id}`, {
        title: 'Mein Blog',
        categoryId: cat.id,
        intervalMinutes: 60,
        notify: true,
        paused: true,
      });
      expect(res.json()).toMatchObject({
        title: 'Mein Blog',
        feedTitle: 'Beispiel-Blog',
        categoryId: cat.id,
        intervalMinutes: 60,
        effectiveIntervalMinutes: 60,
        notify: true,
        paused: true,
      });
      expect((await api('PATCH', `/api/feeds/${id}`, { intervalMinutes: 2 })).statusCode).toBe(400);
      expect((await api('PATCH', `/api/feeds/${id}`, { title: null })).json().title).toBe(
        'Beispiel-Blog',
      );
    });

    it('protects categories that still contain feeds', async () => {
      await addFeed('/rss.xml');
      const res = await api('DELETE', `/api/categories/${categoryId}`);
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe('category_not_empty');
    });

    it('deletes feeds with their entries', async () => {
      const id = (await addFeed('/rss.xml')).json().id;
      expect((await api('DELETE', `/api/feeds/${id}`)).statusCode).toBe(204);
      expect(t.database.db.select().from(entries).all()).toHaveLength(0);
    });

    it('applies the global interval from the settings', async () => {
      expect(
        (await api('PATCH', '/api/settings', { fetchIntervalMinutes: 120 })).json()
          .fetchIntervalMinutes,
      ).toBe(120);
      const feed = (await addFeed('/rss.xml')).json();
      expect(feed.effectiveIntervalMinutes).toBe(120);
    });
  });

  describe('fetching', () => {
    it('fetches due feeds by interval and skips duplicates', async () => {
      const id = (await addFeed('/wechsel.xml')).json().id;
      const db = t.database.db;

      // Noch nicht fällig: nichts passiert.
      expect(await t.app.scheduler.tick()).toBe(0);

      changing = [{ guid: 'b', title: 'B' }, ...changing];
      db.update(feeds)
        .set({ nextFetchAt: new Date(Date.now() - 1000) })
        .where(eq(feeds.id, id))
        .run();
      expect(await t.app.scheduler.tick()).toBe(1);
      expect(
        db
          .select()
          .from(entries)
          .all()
          .map((e) => e.title)
          .sort(),
      ).toEqual(['A', 'B']);
      const after = db.select().from(feeds).where(eq(feeds.id, id)).get()!;
      expect(after.nextFetchAt!.getTime() - Date.now()).toBeGreaterThan(29 * 60_000);

      // Erneuter Abruf ohne neue Einträge erzeugt keine Dubletten.
      db.update(feeds)
        .set({ nextFetchAt: new Date(Date.now() - 1000) })
        .where(eq(feeds.id, id))
        .run();
      await t.app.scheduler.tick();
      expect(db.select().from(entries).all()).toHaveLength(2);

      const fetches = t.database.sqlite
        .prepare("SELECT value, meta FROM events WHERE type = 'feed.fetch' ORDER BY id")
        .all() as { value: number; meta: string }[];
      expect(fetches.map((f) => f.value)).toEqual([1, 1, 0]);
      expect(JSON.parse(fetches[1]!.meta)).toMatchObject({ ok: true, status: 200 });
    });

    it('uses ETag and handles 304', async () => {
      const id = (await addFeed('/etag.xml')).json().id;
      t.database.db
        .update(feeds)
        .set({ nextFetchAt: new Date(0) })
        .where(eq(feeds.id, id))
        .run();
      await t.app.scheduler.tick();
      const feed = (await api('GET', `/api/feeds/${id}`)).json();
      expect(feed.errorCount).toBe(0);
      expect(feed.entryCount).toBe(1);
      expect(server.hits('/etag.xml')).toBeGreaterThanOrEqual(2);
    });

    it('backs off on errors and shows the error', async () => {
      const id = (await addFeed('/wechsel.xml')).json().id;
      const db = t.database.db;
      changingStatus = 500;
      for (const expected of [1, 2]) {
        db.update(feeds)
          .set({ nextFetchAt: new Date(0) })
          .where(eq(feeds.id, id))
          .run();
        await t.app.scheduler.tick();
        const feed = (await api('GET', `/api/feeds/${id}`)).json();
        expect(feed.errorCount).toBe(expected);
        expect(feed.lastError).toBe('Server antwortet mit Status 500');
        // 30 min * 2^n
        const delayMin = (new Date(feed.nextFetchAt).getTime() - Date.now()) / 60_000;
        expect(delayMin).toBeGreaterThan(30 * 2 ** expected - 1);
        expect(delayMin).toBeLessThanOrEqual(30 * 2 ** expected);
      }

      // Erfolg setzt den Fehlerzähler zurück.
      changingStatus = 200;
      await api('POST', `/api/feeds/${id}/refresh`);
      expect((await api('GET', `/api/feeds/${id}`)).json()).toMatchObject({
        errorCount: 0,
        lastError: null,
      });
    });

    it('respects Retry-After', async () => {
      const id = (await addFeed('/wechsel.xml')).json().id;
      changingStatus = 503;
      const feed = (await api('POST', `/api/feeds/${id}/refresh`)).json();
      const delayMin = (new Date(feed.nextFetchAt).getTime() - Date.now()) / 60_000;
      expect(delayMin).toBeGreaterThan(119);
    });

    it('skips paused feeds and disabled users', async () => {
      const id = (await addFeed('/wechsel.xml', {})).json().id;
      const db = t.database.db;
      await api('PATCH', `/api/feeds/${id}`, { paused: true });
      db.update(feeds)
        .set({ nextFetchAt: new Date(0) })
        .run();
      expect(await t.app.scheduler.tick()).toBe(0);

      await api('PATCH', `/api/feeds/${id}`, { paused: false });
      db.update(users).set({ disabled: true }).where(eq(users.username, 'admin')).run();
      expect(await t.app.scheduler.tick()).toBe(0);
      db.update(users).set({ disabled: false }).where(eq(users.username, 'admin')).run();
      expect(await t.app.scheduler.tick()).toBe(1);
    });
  });

  describe('user isolation', () => {
    it('a second user sees nothing of the first', async () => {
      const feedA = (await addFeed('/rss.xml')).json();
      await t.createUser('bert');
      const b = await t.login('bert', 'nutzer-passwort-123');

      expect((await api('GET', '/api/feeds', undefined, b)).json()).toEqual([]);
      expect((await api('GET', '/api/entries', undefined, b)).json().items).toEqual([]);
      const cats = (await api('GET', '/api/categories', undefined, b)).json();
      expect(cats).toHaveLength(1);
      expect(cats[0].id).not.toBe(categoryId);

      expect((await api('GET', `/api/feeds/${feedA.id}`, undefined, b)).statusCode).toBe(404);
      expect((await api('PATCH', `/api/feeds/${feedA.id}`, { paused: true }, b)).statusCode).toBe(
        404,
      );
      expect((await api('DELETE', `/api/feeds/${feedA.id}`, undefined, b)).statusCode).toBe(404);
      expect((await api('POST', `/api/feeds/${feedA.id}/refresh`, undefined, b)).statusCode).toBe(
        404,
      );
      expect(
        (await api('GET', `/api/entries?feedId=${feedA.id}`, undefined, b)).json().items,
      ).toEqual([]);
      expect(
        (await api('PATCH', `/api/categories/${categoryId}`, { name: 'Gekapert' }, b)).statusCode,
      ).toBe(404);
      expect((await api('DELETE', `/api/categories/${categoryId}`, undefined, b)).statusCode).toBe(
        404,
      );
      expect(
        (await api('POST', '/api/feeds', { url: `${server.url}/atom.xml`, categoryId }, b))
          .statusCode,
      ).toBe(400);

      // Gleicher Feed bei Nutzer B ist ein eigener Feed mit eigenen Einträgen.
      const catB = cats[0].id;
      expect(
        (await api('POST', '/api/feeds', { url: `${server.url}/rss.xml`, categoryId: catB }, b))
          .statusCode,
      ).toBe(201);
      expect((await api('GET', '/api/entries', undefined, b)).json().items).toHaveLength(3);
      expect((await api('GET', '/api/entries')).json().items).toHaveLength(3);
      expect((await api('GET', `/api/feeds/${feedA.id}`)).json().title).toBe('Beispiel-Blog');
    });
  });

  it('counts entries per feed, feeds per category and feeds per user correctly', async () => {
    await t.createUser('zweiter');
    const other = await t.login('zweiter', 'nutzer-passwort-123');
    const otherCat = (await api('GET', '/api/categories', undefined, other)).json()[0].id;
    await api('POST', '/api/feeds', { url: `${server.url}/atom.xml`, categoryId: otherCat }, other);

    const cat2 = (await api('POST', '/api/categories', { name: 'Zwei', color: '#22c55e' })).json()
      .id;
    const rssFeed = (await addFeed('/rss.xml')).json();
    const atomFeed = (
      await api('POST', '/api/feeds', { url: `${server.url}/atom.xml`, categoryId: cat2 })
    ).json();
    expect(rssFeed.entryCount).toBe(3);
    expect(atomFeed.entryCount).toBe(2);
    expect(
      (await api('GET', '/api/feeds'))
        .json()
        .map((f: { entryCount: number }) => f.entryCount)
        .sort(),
    ).toEqual([2, 3]);

    const cats = (await api('GET', '/api/categories')).json() as {
      id: number;
      feedCount: number;
    }[];
    expect(cats.find((c) => c.id === categoryId)!.feedCount).toBe(1);
    expect(cats.find((c) => c.id === cat2)!.feedCount).toBe(1);

    const users = (await api('GET', '/api/admin/users')).json() as {
      username: string;
      feedCount: number;
    }[];
    expect(Object.fromEntries(users.map((u) => [u.username, u.feedCount]))).toEqual({
      admin: 2,
      zweiter: 1,
    });
  });

  it('pages through entries newest first', async () => {
    await addFeed('/rss.xml');
    await addFeed('/atom.xml');
    const first = (await api('GET', '/api/entries?limit=3')).json();
    expect(first.items).toHaveLength(3);
    expect(first.nextCursor).not.toBeNull();
    const second = (await api('GET', `/api/entries?limit=3&cursor=${first.nextCursor}`)).json();
    expect(second.items).toHaveLength(2);
    expect(second.nextCursor).toBeNull();
    const all = [...first.items, ...second.items].map(
      (e: { publishedAt: string | null; fetchedAt: string }) =>
        new Date(e.publishedAt ?? e.fetchedAt).getTime(),
    );
    expect([...all].sort((a, b) => b - a)).toEqual(all);
  });
});
