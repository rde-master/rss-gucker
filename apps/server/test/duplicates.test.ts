import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { testHttpClient } from './helpers.js';
import { startTestServer, type TestServer } from './test-server.js';

type Item = { guid: string; title: string; date: string };
const rss = (name: string, items: Item[]) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>${name}</title>${items
    .map(
      (i) =>
        `<item><guid>${i.guid}</guid><title>${i.title}</title><link>https://n.example/${i.guid}</link><pubDate>${new Date(i.date).toUTCString()}</pubDate></item>`,
    )
    .join('')}</channel></rss>`;

describe('duplicate entries across feeds', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  const ids: Record<string, number> = {};

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/a.xml', (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      res.end(
        rss('Alpha', [
          { guid: 'a1', title: 'Neue Grafikkarte vorgestellt', date: '2026-12-01T10:00:00Z' },
          { guid: 'a2', title: 'Nur bei Alpha', date: '2026-12-01T09:00:00Z' },
          // Gleicher Titel im selben Feed zählt nicht als Duplikat.
          { guid: 'a3', title: 'Nur bei Alpha', date: '2026-11-30T09:00:00Z' },
        ]),
      );
    });
    server.route('/b.xml', (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      res.end(
        rss('Beta', [
          { guid: 'b1', title: 'Neue Grafikkarte vorgestellt', date: '2026-12-01T11:00:00Z' },
          { guid: 'b2', title: 'Neue Grafikkarte vorgestellt', date: '2026-11-20T11:00:00Z' },
          { guid: 'b3', title: 'neue grafikkarte vorgestellt', date: '2026-12-01T08:00:00Z' },
        ]),
      );
    });
    server.route('/c.xml', (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      res.end(
        rss('Gamma', [
          { guid: 'c1', title: 'Neue Grafikkarte vorgestellt', date: '2026-12-01T12:00:00Z' },
        ]),
      );
    });
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    t = await createTestApp({}, testHttpClient());
    cookie = await t.login(ADMIN.username, ADMIN.password);
    const categoryId = (await api('GET', '/api/categories')).json()[0].id;
    for (const name of ['a', 'b', 'c']) {
      ids[name] = (
        await api('POST', '/api/feeds', { url: `${server.url}/${name}.xml`, categoryId })
      ).json().id;
    }
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST', url: string, payload?: object) =>
    t.request({ method, url, cookie, ...(payload ? { payload } : {}) });
  type Dup = { id: number; feedId: number; feedTitle: string; publishedAt: string };
  type ListEntry = { id: number; title: string; feedId: number; duplicates: Dup[] };
  const list = async (): Promise<ListEntry[]> =>
    (await api('GET', '/api/entries?limit=50')).json().items;

  it('lists the other feeds with an identical title, newest entry per feed', async () => {
    const items = await list();
    const alpha = items.find((e) => e.feedId === ids.a && e.title.startsWith('Neue'))!;
    expect(alpha.duplicates.map((d) => d.feedTitle)).toEqual(['Gamma', 'Beta']);
    expect(alpha.duplicates[1]).toMatchObject({
      feedId: ids.b,
      publishedAt: '2026-12-01T11:00:00.000Z',
    });

    const gamma = items.find((e) => e.feedId === ids.c)!;
    expect(gamma.duplicates.map((d) => d.feedTitle)).toEqual(['Beta', 'Alpha']);

    // Abweichende Schreibweise und Wiederholungen im selben Feed sind keine Duplikate.
    const lower = items.find((e) => e.title === 'neue grafikkarte vorgestellt')!;
    expect(lower.duplicates).toEqual([]);
    for (const e of items.filter((e) => e.title === 'Nur bei Alpha')) {
      expect(e.duplicates).toEqual([]);
    }
  });

  it('includes duplicates in the entry detail and in search results', async () => {
    const gamma = (await list()).find((e) => e.feedId === ids.c)!;
    const detail = (await api('GET', `/api/entries/${gamma.id}`)).json();
    expect(detail.duplicates).toHaveLength(2);
    const hits = (await api('GET', '/api/search?q=Grafikkarte')).json().items as ListEntry[];
    expect(hits.find((e) => e.id === gamma.id)!.duplicates).toHaveLength(2);
  });

  it('only matches entries of the same user', async () => {
    await api('POST', '/api/admin/users', { username: 'zweiter', password: 'zweites-passwort-1' });
    const other = await t.login('zweiter', 'zweites-passwort-1');
    const categoryId = (
      await t.request({ method: 'GET', url: '/api/categories', cookie: other })
    ).json()[0].id;
    await t.request({
      method: 'POST',
      url: '/api/feeds',
      cookie: other,
      payload: { url: `${server.url}/c.xml`, categoryId },
    });
    const items = (await t.request({ method: 'GET', url: '/api/entries', cookie: other })).json()
      .items as ListEntry[];
    expect(items).toHaveLength(1);
    expect(items[0]!.duplicates).toEqual([]);
  });
});
