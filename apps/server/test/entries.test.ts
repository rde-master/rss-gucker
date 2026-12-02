import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

describe('entry states', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let catA: number;
  let catB: number;

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/rss.xml', send(fixture('rss2.xml'), 'application/rss+xml'));
    server.route('/atom.xml', send(fixture('atom.xml'), 'application/atom+xml'));
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    t = await createTestApp();
    cookie = await t.login(ADMIN.username, ADMIN.password);
    catA = (await api('GET', '/api/categories')).json()[0].id;
    catB = (await api('POST', '/api/categories', { name: 'B', color: '#22c55e' })).json().id;
    await api('POST', '/api/feeds', { url: `${server.url}/rss.xml`, categoryId: catA });
    await api('POST', '/api/feeds', { url: `${server.url}/atom.xml`, categoryId: catB });
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, c?: string) =>
    t.request({ method, url, cookie: c ?? cookie, ...(payload ? { payload } : {}) });
  const list = async (query = '') => (await api('GET', `/api/entries${query}`)).json();
  const ids = async (query: string) => (await list(query)).items.map((e: { id: number }) => e.id);
  const eventTypes = () =>
    t.database.sqlite
      .prepare('SELECT type, value FROM events WHERE type LIKE ? ORDER BY id')
      .all('entry.%') as {
      type: string;
      value: number | null;
    }[];

  it('starts with all entries unread and counts them per category', async () => {
    expect(await ids('?state=unread')).toHaveLength(5);
    const counts = (await api('GET', '/api/entries/counts')).json();
    expect(counts).toEqual({
      unread: 5,
      byCategory: { [catA]: 3, [catB]: 2 },
      readLater: { total: 0, unread: 0 },
      filtered: 0,
    });
  });

  it('marks unread entries as seen in batches, without downgrading read ones', async () => {
    const [a, b, c] = await ids('?state=unread');
    await api('POST', `/api/entries/${c}/read`);
    const res = await api('POST', '/api/entries/seen', { ids: [a, b, c, a] });
    expect(res.json()).toEqual({ updated: 2 });
    expect(await ids('?state=seen&sort=seen')).toEqual(expect.arrayContaining([a, b]));
    expect(await ids('?state=read')).toEqual([c]);
    expect(await ids('?state=unread')).toHaveLength(2);
    expect(eventTypes()).toEqual([
      { type: 'entry.read', value: null },
      { type: 'entry.seen', value: 2 },
    ]);
  });

  it('opening an entry marks it read and returns the details', async () => {
    const [id] = await ids('?state=unread');
    const res = await api('POST', `/api/entries/${id}/read`);
    expect(res.statusCode).toBe(200);
    const entry = res.json();
    expect(entry).toMatchObject({
      id,
      state: 'read',
      categoryId: expect.any(Number),
      categoryName: expect.any(String),
    });
    expect(entry.readAt).not.toBeNull();
    // Zweites Öffnen ändert nichts und erzeugt kein weiteres Ereignis.
    await api('POST', `/api/entries/${id}/read`);
    expect(eventTypes().filter((e) => e.type === 'entry.read')).toHaveLength(1);
  });

  it('returns sanitized html in the details', async () => {
    const entries = (await list('?state=unread')).items as { id: number; title: string }[];
    const id = entries.find((e) => e.title === 'Größer & schöner')!.id;
    const detail = (await api('GET', `/api/entries/${id}`)).json();
    expect(detail.html).toContain('Voller');
    expect(detail.html).not.toMatch(/script/i);
    expect(detail.state).toBe('unread'); // Lesen der Details allein ändert den Zustand nicht
  });

  it('marks an entry unread again', async () => {
    const [id] = await ids('?state=unread');
    await api('POST', `/api/entries/${id}/read`);
    const res = (await api('POST', `/api/entries/${id}/unread`)).json();
    expect(res).toMatchObject({ state: 'unread', readAt: null, seenAt: null });
    expect(await ids('?state=read')).toEqual([]);
  });

  it('marks all as read only up to the snapshot and optionally per category', async () => {
    const first = await list('?state=unread');
    const perCat = await api('POST', '/api/entries/mark-all-read', {
      maxId: first.snapshotId,
      categoryId: catB,
    });
    expect(perCat.json()).toEqual({ updated: 2 });
    expect((await api('GET', '/api/entries/counts')).json()).toEqual({
      unread: 3,
      byCategory: { [catA]: 3 },
      readLater: { total: 0, unread: 0 },
      filtered: 0,
    });

    // Snapshot vor dem Eintreffen neuer Einträge: die neueren bleiben ungelesen.
    const oldest = Math.min(...(await ids('?state=unread')));
    const all = await api('POST', '/api/entries/mark-all-read', { maxId: oldest });
    expect(all.json()).toEqual({ updated: 1 });
    expect(await ids('?state=unread')).toHaveLength(2);
  });

  it('sorts the read view by time of reading', async () => {
    const [a, b] = await ids('?state=unread');
    await api('POST', `/api/entries/${b}/read`);
    await new Promise((r) => setTimeout(r, 5));
    await api('POST', `/api/entries/${a}/read`);
    expect(await ids('?state=read&sort=read')).toEqual([a, b]);
  });

  it('records view usage on the first page only', async () => {
    const first = await list('?state=unread&view=overview&limit=2');
    await list(`?state=unread&view=overview&limit=2&cursor=${first.nextCursor}`);
    const views = t.database.sqlite
      .prepare("SELECT meta FROM events WHERE type = 'view.opened'")
      .all() as { meta: string }[];
    expect(views.map((v) => JSON.parse(v.meta))).toEqual([{ view: 'overview' }]);
  });

  it('records external opens', async () => {
    const [id] = await ids('');
    expect((await api('POST', `/api/entries/${id}/external`)).statusCode).toBe(204);
    expect(eventTypes()).toEqual([{ type: 'entry.external_open', value: null }]);
  });

  it('isolates entry states between users', async () => {
    const [id] = await ids('?state=unread');
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    expect((await api('GET', `/api/entries/${id}`, undefined, b)).statusCode).toBe(404);
    expect((await api('POST', `/api/entries/${id}/read`, undefined, b)).statusCode).toBe(404);
    expect((await api('POST', `/api/entries/${id}/unread`, undefined, b)).statusCode).toBe(404);
    expect((await api('POST', `/api/entries/${id}/external`, undefined, b)).statusCode).toBe(404);
    expect((await api('POST', '/api/entries/seen', { ids: [id] }, b)).json()).toEqual({
      updated: 0,
    });
    expect((await api('POST', '/api/entries/mark-all-read', { maxId: 9999 }, b)).json()).toEqual({
      updated: 0,
    });
    expect(await ids('?state=unread')).toHaveLength(5);
  });

  it('toggles read later and lists those entries by time of marking', async () => {
    const [a, b] = await ids('?state=unread');
    expect(
      (await api('POST', `/api/entries/${b}/read-later`, { value: true })).json(),
    ).toMatchObject({ readLater: true });
    await new Promise((r) => setTimeout(r, 5));
    await api('POST', `/api/entries/${a}/read-later`, { value: true });
    expect(await ids('?readLater=true&sort=later')).toEqual([a, b]);
    await api('POST', `/api/entries/${a}/read-later`, { value: false });
    expect(await ids('?readLater=true&sort=later')).toEqual([b]);
    // Zustand bleibt unverändert.
    expect((await api('GET', `/api/entries/${b}`)).json().state).toBe('unread');

    // Zähler: vorgemerkt insgesamt und davon ungelesen; nur eigene Einträge.
    await api('POST', `/api/entries/${a}/read-later`, { value: true });
    await api('POST', `/api/entries/${a}/read`);
    expect((await api('GET', '/api/entries/counts')).json().readLater).toEqual({
      total: 2,
      unread: 1,
    });
    await t.createUser('zaehler');
    const other = await t.login('zaehler', 'nutzer-passwort-123');
    expect((await api('GET', '/api/entries/counts', undefined, other)).json().readLater).toEqual({
      total: 0,
      unread: 0,
    });
    await api('POST', `/api/entries/${a}/read-later`, { value: false });
    expect(
      eventTypes()
        .filter((e) => e.type === 'entry.read_later')
        .map((e) => e.value),
    ).toEqual([1, 1, 0, 1, 0]);
  });

  it('validates input', async () => {
    expect((await api('POST', '/api/entries/seen', { ids: [] })).statusCode).toBe(400);
    expect(
      (
        await api('POST', '/api/entries/seen', {
          ids: Array.from({ length: 501 }, (_, i) => i + 1),
        })
      ).statusCode,
    ).toBe(400);
    expect((await api('GET', '/api/entries?state=kaputt')).statusCode).toBe(400);
  });

  it('stores view mode and grouping per user', async () => {
    const res = await api('PATCH', '/api/settings', { viewMode: 'tiles', grouping: 'category' });
    expect(res.json()).toMatchObject({ viewMode: 'tiles', grouping: 'category' });
    expect((await api('GET', '/api/auth/me')).json().settings).toMatchObject({
      viewMode: 'tiles',
      grouping: 'category',
    });
    expect((await api('PATCH', '/api/settings', { viewMode: 'mosaik' })).statusCode).toBe(400);
  });
});
