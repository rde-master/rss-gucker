import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SNIPPET_MARK_END, SNIPPET_MARK_START } from '@rss-gucker/shared';
import { toFtsQuery } from '../src/search/service.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

function rss(title: string, items: [string, string][], day = 20) {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${title}</title>${items
    .map(
      ([t, d], i) =>
        `<item><guid>${title}-${i}</guid><title>${t}</title><pubDate>${new Date(Date.UTC(2026, 10, day + i)).toUTCString()}</pubDate><description>${d}</description></item>`,
    )
    .join('')}</channel></rss>`;
}

describe('search', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let catA: number;
  let catB: number;
  let feedB: number;

  beforeAll(async () => {
    server = await startTestServer();
    server.route(
      '/a.xml',
      send(
        rss('Technik', [
          ['Neue Grafikkarten vorgestellt', 'Die Hersteller zeigen schnellere Grafikkarten.'],
          ['Datenbanken im Vergleich', 'SQLite, Postgres und mehr.'],
          ['Über Größenordnungen', 'Ein Text mit Umlauten: Größe, Übermaß.'],
        ]),
        'application/rss+xml',
      ),
    );
    server.route(
      '/b.xml',
      send(
        rss(
          'Politik',
          [
            [
              'Haushalt beschlossen',
              'Der Bundestag hat den Haushalt für Grafikkarten-Förderung beschlossen.',
            ],
          ],
          25,
        ),
        'application/rss+xml',
      ),
    );
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    t = await createTestApp();
    cookie = await t.login(ADMIN.username, ADMIN.password);
    catA = (await api('GET', '/api/categories')).json()[0].id;
    catB = (await api('POST', '/api/categories', { name: 'Politik', color: '#ef4444' })).json().id;
    await api('POST', '/api/feeds', { url: `${server.url}/a.xml`, categoryId: catA });
    feedB = (
      await api('POST', '/api/feeds', { url: `${server.url}/b.xml`, categoryId: catB })
    ).json().id;
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST', url: string, payload?: object, c = cookie) =>
    t.request({ method, url, cookie: c, ...(payload ? { payload } : {}) });
  const search = async (query: string, c = cookie) => {
    const res = await api('GET', `/api/search?${query}`, undefined, c);
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as { total: number; items: { id: number; title: string; snippet: string }[] };
  };
  const titles = async (query: string) => (await search(query)).items.map((i) => i.title);

  it('finds entries by words in title and text, with prefix matching', async () => {
    expect((await titles('q=grafikkarte')).sort()).toEqual([
      'Haushalt beschlossen',
      'Neue Grafikkarten vorgestellt',
    ]);
    expect(await titles('q=sqlite')).toEqual(['Datenbanken im Vergleich']);
    expect(await titles('q=haushalt+bundestag')).toEqual(['Haushalt beschlossen']);
    expect(await titles('q=haushalt+sqlite')).toEqual([]);
  });

  it('ignores accents and umlauts', async () => {
    expect(await titles('q=grosse')).toEqual([]); // ß ist kein Akzent
    expect(await titles('q=ubermass')).toEqual([]);
    expect(await titles('q=Größe')).toEqual(['Über Größenordnungen']);
    expect(await titles('q=uber')).toEqual(['Über Größenordnungen']);
  });

  it('ranks title matches first and can sort by date', async () => {
    expect((await titles('q=grafikkarten'))[0]).toBe('Neue Grafikkarten vorgestellt');
    // Nach Datum: der neuere Eintrag (Politik, 25.11.) zuerst, obwohl der Titel nicht passt.
    expect(await titles('q=grafikkarten&sort=date')).toEqual([
      'Haushalt beschlossen',
      'Neue Grafikkarten vorgestellt',
    ]);
    expect(await titles('q=haushalt+OR+datenbanken&sort=date')).toEqual([]);
  });

  it('marks matches in the snippet', async () => {
    const hit = (await search('q=bundestag')).items[0]!;
    expect(hit.snippet).toContain(`${SNIPPET_MARK_START}Bundestag${SNIPPET_MARK_END}`);
  });

  it('filters by category, feed and state, including read later', async () => {
    expect(await titles(`q=grafikkarten&categoryId=${catB}`)).toEqual(['Haushalt beschlossen']);
    expect(await titles(`q=grafikkarten&feedId=${feedB}`)).toEqual(['Haushalt beschlossen']);
    const id = (await search('q=sqlite')).items[0]!.id;
    await api('POST', `/api/entries/${id}/read`);
    expect(await titles('q=sqlite&state=read')).toEqual(['Datenbanken im Vergleich']);
    expect(await titles('q=sqlite&state=unread')).toEqual([]);
    expect(await titles('q=sqlite&state=later')).toEqual([]);
    await api('POST', `/api/entries/${id}/read-later`, { value: true });
    expect(await titles('q=sqlite&state=later')).toEqual(['Datenbanken im Vergleich']);
  });

  it('treats fts syntax in the input as plain words', async () => {
    expect(toFtsQuery('foo OR bar* "x" NEAR(a b) -c ^d')).toBe(
      '"foo"* "OR"* "bar"* "x"* "NEAR"* "a"* "b"* "c"* "d"*',
    );
    expect(toFtsQuery('  !!! ')).toBeNull();
    for (const q of ['"', '*', 'a"b', 'NOT', '(((', 'title:x']) {
      expect((await api('GET', `/api/search?q=${encodeURIComponent(q)}`)).statusCode, q).toBe(200);
    }
    expect((await api('GET', '/api/search?q=')).statusCode).toBe(400);
  });

  it('pages results and records searches', async () => {
    const first = await search('q=grafikkarten&limit=1');
    expect(first.total).toBe(2);
    expect(first.items).toHaveLength(1);
    const second = await search('q=grafikkarten&limit=1&offset=1');
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
    const events = t.database.sqlite
      .prepare("SELECT value FROM events WHERE type = 'search.performed'")
      .all();
    expect(events).toEqual([{ value: 2 }]);
  });

  it('only searches the own entries', async () => {
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    expect(await search('q=grafikkarten', b)).toEqual({ total: 0, items: [] });
  });

  it('keeps the index in sync with full text and deletions', async () => {
    const id = (await search('q=sqlite')).items[0]!.id;
    t.database.sqlite
      .prepare("UPDATE entries SET content_text = 'Volltext über Raumfahrt' WHERE id = ?")
      .run(id);
    expect(await titles('q=raumfahrt')).toEqual(['Datenbanken im Vergleich']);
    t.database.sqlite.prepare('DELETE FROM entries WHERE id = ?').run(id);
    expect(await titles('q=raumfahrt')).toEqual([]);
  });
});
