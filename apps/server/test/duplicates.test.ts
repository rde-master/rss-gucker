import { readFileSync } from 'node:fs';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { entries, feeds } from '../src/db/schema.js';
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
  let gammaItems: Item[];

  let sent: Record<string, string>[];
  beforeAll(async () => {
    server = await startTestServer();
    server.route('/1/messages.json', (req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        sent.push(Object.fromEntries(new URLSearchParams(body)));
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 1 }));
      });
    });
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
      res.end(rss('Gamma', gammaItems));
    });
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    gammaItems = [
      { guid: 'c1', title: 'Neue Grafikkarte vorgestellt', date: '2026-12-01T12:00:00Z' },
    ];
    sent = [];
    t = await createTestApp({ WIDGET_RATE_LIMIT: '1000' }, testHttpClient(), {
      pushoverBaseUrl: `${server.url}/1`,
    });
    cookie = await t.login(ADMIN.username, ADMIN.password);
    const categoryId = (await api('GET', '/api/categories')).json()[0].id;
    for (const name of ['a', 'b', 'c']) {
      ids[name] = (
        await api('POST', '/api/feeds', {
          url: `${server.url}/${name}.xml`,
          categoryId,
          notify: true,
        })
      ).json().id;
    }
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    t.request({ method, url, cookie, ...(payload ? { payload } : {}) });
  type Dup = { id: number; feedId: number; feedTitle: string; publishedAt: string };
  type ListEntry = { id: number; title: string; feedId: number; duplicates: Dup[] };
  const list = async (): Promise<ListEntry[]> =>
    (await api('GET', '/api/entries?limit=50')).json().items;

  const titled = (items: ListEntry[], title: string) => items.filter((e) => e.title === title);
  const feedEntries = async (feed: string): Promise<(ListEntry & { state: string })[]> =>
    (await api('GET', `/api/entries?feedId=${ids[feed]}&limit=50`)).json().items;
  const card = 'Neue Grafikkarte vorgestellt';

  it('shows a post once, as the first stored entry, listing the other feeds', async () => {
    const items = await list();
    const [primary, ...rest] = titled(items, card);
    expect(rest).toEqual([]);
    expect(primary!.feedId).toBe(ids.a);
    expect(primary!.duplicates.map((d) => d.feedTitle)).toEqual(['Gamma', 'Beta']);
    expect(primary!.duplicates[1]).toMatchObject({
      feedId: ids.b,
      publishedAt: '2026-12-01T11:00:00.000Z',
    });

    // Abweichende Schreibweise und Wiederholungen im selben Feed sind keine Duplikate.
    expect(titled(items, 'neue grafikkarte vorgestellt')[0]!.duplicates).toEqual([]);
    expect(titled(items, 'Nur bei Alpha')).toHaveLength(2);

    // In der Ansicht eines Feeds erscheint sein eigener Eintrag.
    const gamma = await feedEntries('c');
    expect(gamma).toHaveLength(1);
    expect(gamma[0]!.duplicates.map((d) => d.feedTitle)).toEqual(['Beta', 'Alpha']);

    // Zähler: der doppelte Beitrag zählt einmal (Alpha 3 + Beta „neue grafikkarte …“).
    expect(items).toHaveLength(4);
    expect((await api('GET', '/api/entries/counts')).json().unread).toBe(4);
  });

  it('reads, sees and unreads all copies together', async () => {
    const primary = titled(await list(), card)[0]!;
    const states = async () =>
      [...(await feedEntries('b')), ...(await feedEntries('c'))]
        .filter((e) => e.title === card)
        .map((e) => e.state);

    await api('POST', '/api/entries/seen', { ids: [primary.id] });
    expect(await states()).toEqual(['seen', 'seen', 'seen']);
    await api('POST', `/api/entries/${primary.id}/read`);
    expect(await states()).toEqual(['read', 'read', 'read']);
    await api('POST', `/api/entries/${primary.id}/unread`);
    expect(await states()).toEqual(['unread', 'unread', 'unread']);

    const { snapshotId } = (await api('GET', '/api/entries')).json();
    await api('POST', '/api/entries/mark-all-read', { maxId: snapshotId });
    expect(await states()).toEqual(['read', 'read', 'read']);
    expect((await api('GET', '/api/entries/counts')).json().unread).toBe(0);
  });

  it('gives a copy fetched later the state of the existing post', async () => {
    await api('PATCH', '/api/notifications/settings', {
      pushoverUserKey: 'u'.repeat(30),
      pushoverAppToken: 'a'.repeat(30),
    });
    const [first] = titled(await list(), 'Nur bei Alpha').sort((a, b) => a.id - b.id);
    await api('POST', `/api/entries/${first!.id}/read`);
    gammaItems.push(
      { guid: 'c2', title: 'Nur bei Alpha', date: '2026-12-02T09:00:00Z' },
      { guid: 'c3', title: 'Ganz neu bei Gamma', date: '2026-12-02T10:00:00Z' },
    );
    t.database.db
      .update(feeds)
      .set({ nextFetchAt: new Date(0), etag: null, lastModified: null })
      .run();
    await t.app.scheduler.tick();

    const gamma = await feedEntries('c');
    expect(gamma.find((e) => e.title === 'Ganz neu bei Gamma')!.state).toBe('unread');
    expect(gamma.find((e) => e.title === 'Nur bei Alpha')!.state).toBe('read');
    // Die neue Kopie erscheint nicht zusätzlich in der Übersicht und wird nicht gemeldet.
    expect(titled(await list(), 'Nur bei Alpha').every((e) => e.feedId === ids.a)).toBe(true);
    const messages = sent.map((m) => m.message).join('\n');
    expect(messages).toContain('Ganz neu bei Gamma');
    expect(messages).not.toContain('Nur bei Alpha');
  });

  it('migration aligns the state of existing copies (read before seen before unread)', async () => {
    const copies = [...(await feedEntries('a')), ...(await feedEntries('b'))].filter(
      (e) => e.title === card,
    );
    // Zustand wie vor dem Update: Kopien unabhängig voneinander markiert.
    t.database.db
      .update(entries)
      .set({ state: 'seen', seenAt: new Date('2026-12-01T13:00:00Z') })
      .where(inArray(entries.id, [copies[0]!.id]))
      .run();
    t.database.db
      .update(entries)
      .set({ state: 'read', readAt: new Date('2026-12-01T14:00:00Z') })
      .where(inArray(entries.id, [copies[1]!.id]))
      .run();
    t.database.sqlite.exec(
      readFileSync(new URL('../drizzle/0013_sync_duplicate_states.sql', import.meta.url), 'utf8'),
    );
    const all = [
      ...(await feedEntries('a')),
      ...(await feedEntries('b')),
      ...(await feedEntries('c')),
    ];
    expect(all.filter((e) => e.title === card).map((e) => e.state)).toEqual([
      'read',
      'read',
      'read',
      'read',
    ]);
    // Wiederholungen im selben Feed bleiben unberührt.
    expect(all.filter((e) => e.title === 'Nur bei Alpha').map((e) => e.state)).toEqual([
      'unread',
      'unread',
    ]);
  });

  it('counts a post once in widgets, except in a single-feed widget', async () => {
    const token = (await api('POST', '/api/tokens/widget')).json().token;
    const widget = async (filterType: string, filterId: number | null) => {
      const created = (
        await api('POST', '/api/widgets', {
          name: filterType,
          filterType,
          filterId,
          label: 'Ungelesen',
          size: 'small',
          backgroundColor: '#111111',
          textColor: '#ffffff',
          accentColor: '#f97316',
        })
      ).json();
      return (
        await t.app.inject({
          method: 'GET',
          url: `/api/widget/${created.id}`,
          headers: { authorization: `Bearer ${token}` },
        })
      ).json().count;
    };
    expect(await widget('all', null)).toBe(4);
    expect(await widget('feed', ids.c!)).toBe(1);
  });

  it('includes duplicates in the entry detail and in search results', async () => {
    const gamma = (await feedEntries('c'))[0]!;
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
