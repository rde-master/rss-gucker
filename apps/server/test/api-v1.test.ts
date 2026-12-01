import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ContentWorker } from '../src/content/worker.js';
import { tokens, users } from '../src/db/schema.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

function rss(name: string, n: number, day = 20) {
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${name}</title>${Array.from(
    { length: n },
    (_, i) =>
      `<item><guid>${name}-${i + 1}</guid><title>${name} ${i + 1}</title><pubDate>${new Date(Date.UTC(2026, 10, day + i)).toUTCString()}</pubDate><description>&lt;p&gt;Text &lt;b&gt;fett&lt;/b&gt; zu ${name} ${i + 1}&lt;/p&gt;</description></item>`,
  ).join('')}</channel></rss>`;
}

describe('api v1', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let token: string;
  let catA: number;
  let catB: number;
  let feedB: number;

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/a.xml', send(rss('Alpha', 3), 'application/rss+xml'));
    server.route('/b.xml', send(rss('Beta', 2, 25), 'application/rss+xml'));
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    t = await createTestApp({ API_RATE_LIMIT: '1000' });
    cookie = await t.login(ADMIN.username, ADMIN.password);
    catA = (await ui('GET', '/api/categories')).json()[0].id;
    catB = (await ui('POST', '/api/categories', { name: 'B', color: '#22c55e' })).json().id;
    await ui('POST', '/api/feeds', { url: `${server.url}/a.xml`, categoryId: catA });
    feedB = (
      await ui('POST', '/api/feeds', { url: `${server.url}/b.xml`, categoryId: catB })
    ).json().id;
    await new ContentWorker(
      t.database.db,
      t.app.ctx.http,
      t.app.ctx.images,
      t.app.log,
    ).processEntries();
    token = (await ui('POST', '/api/tokens/api')).json().token;
  });
  afterEach(() => t.close());

  const ui = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object, c = cookie) =>
    t.request({ method, url, cookie: c, ...(payload ? { payload } : {}) });
  const api = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
    tok: string | null = token,
  ) =>
    t.app.inject({
      method,
      url: `/api/v1${url}`,
      headers: tok ? { authorization: `Bearer ${tok}` } : {},
      ...(payload ? { payload } : {}),
    });
  const titles = async (query: string) =>
    (await api('GET', `/entries${query}`)).json().items.map((e: { title: string }) => e.title);

  describe('tokens', () => {
    it('shows the token once and stores only a hash', async () => {
      expect(token).toMatch(/^rssg_api_[A-Za-z0-9_-]{43}$/);
      const overview = (await ui('GET', '/api/tokens')).json();
      expect(overview.api).toMatchObject({ kind: 'api', prefix: token.slice(0, 13) });
      expect(overview.widget).toBeNull();
      const row = t.database.db.select().from(tokens).get()!;
      expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(JSON.stringify(row)).not.toContain(token);
    });

    it('regenerating invalidates the old token; revoking removes it', async () => {
      const fresh = (await ui('POST', '/api/tokens/api')).json().token;
      expect((await api('GET', '/feeds', undefined, token)).statusCode).toBe(401);
      expect((await api('GET', '/feeds', undefined, fresh)).statusCode).toBe(200);
      expect((await ui('DELETE', '/api/tokens/api')).statusCode).toBe(204);
      expect((await api('GET', '/feeds', undefined, fresh)).statusCode).toBe(401);
    });

    it('records last use', async () => {
      await api('GET', '/feeds');
      expect((await ui('GET', '/api/tokens')).json().api.lastUsedAt).not.toBeNull();
    });
  });

  describe('authentication', () => {
    it('rejects missing, wrong and widget tokens and session cookies', async () => {
      const none = await api('GET', '/entries', undefined, null);
      expect(none.statusCode).toBe(401);
      expect(none.headers['www-authenticate']).toContain('Bearer');
      expect((await api('GET', '/entries', undefined, 'rssg_api_falsch')).statusCode).toBe(401);
      const widget = (await ui('POST', '/api/tokens/widget')).json().token;
      expect((await api('GET', '/entries', undefined, widget)).statusCode).toBe(401);
      expect(
        (await t.app.inject({ method: 'GET', url: '/api/v1/entries', headers: { cookie } }))
          .statusCode,
      ).toBe(401);
    });

    it('rejects tokens of disabled users', async () => {
      t.database.db.update(users).set({ disabled: true }).where(eq(users.username, 'admin')).run();
      expect((await api('GET', '/feeds')).statusCode).toBe(401);
    });

    it('serves the OpenAPI document without a token', async () => {
      const res = await api('GET', '/openapi.json', undefined, null);
      expect(res.statusCode).toBe(200);
      const doc = res.json();
      expect(doc.openapi).toBe('3.1.0');
      expect(Object.keys(doc.paths)).toEqual([
        '/entries',
        '/entries/{id}',
        '/entries/{id}/ai',
        '/search',
        '/feeds',
        '/categories',
      ]);
      expect(Object.keys(doc.components.schemas)).toEqual(
        expect.arrayContaining([
          'Entry',
          'EntryPage',
          'AiResult',
          'AiResultInput',
          'Feed',
          'Category',
          'Error',
        ]),
      );
      expect(JSON.stringify(doc)).not.toContain('#/$defs/');
      const params = doc.paths['/entries'].get.parameters.map((p: { name: string }) => p.name);
      expect(params).toEqual(
        expect.arrayContaining([
          'state',
          'categoryId',
          'feedId',
          'from',
          'to',
          'sinceId',
          'since',
          'cursor',
          'html',
        ]),
      );
    });
  });

  describe('reading', () => {
    it('returns entries with metadata, markdown and text; html on request', async () => {
      const page = (await api('GET', '/entries?limit=1')).json();
      const entry = page.items[0];
      expect(entry).toMatchObject({
        title: 'Beta 2',
        state: 'unread',
        feed: { id: feedB, title: 'Beta' },
        category: { id: catB, name: 'B' },
        fulltext: 'none',
        ai: null,
        content: { markdown: 'Text **fett** zu Beta 2', text: 'Text fett zu Beta 2' },
      });
      expect(entry.content.html).toBeUndefined();
      const withHtml = (await api('GET', `/entries/${entry.id}?html=true`)).json();
      expect(withHtml.content.html).toBe('<p>Text <b>fett</b> zu Beta 2</p>');
      expect(
        (await api('GET', '/entries?content=false&limit=1')).json().items[0].content,
      ).toBeUndefined();
    });

    it('filters by state, category, feed, read later, time and since id; pages with a cursor', async () => {
      expect(await titles(`?categoryId=${catA}`)).toEqual(['Alpha 3', 'Alpha 2', 'Alpha 1']);
      expect(await titles(`?feedId=${feedB}`)).toEqual(['Beta 2', 'Beta 1']);
      expect(await titles('?from=2026-11-21T00:00:00Z&to=2026-11-25T23:59:59Z')).toEqual([
        'Beta 1',
        'Alpha 3',
        'Alpha 2',
      ]);

      const all = (await api('GET', '/entries?sort=id')).json().items as {
        id: number;
        title: string;
      }[];
      expect(all.map((e) => e.title)).toEqual([
        'Alpha 1',
        'Alpha 2',
        'Alpha 3',
        'Beta 1',
        'Beta 2',
      ]);
      expect(await titles(`?sinceId=${all[2]!.id}&sort=id`)).toEqual(['Beta 1', 'Beta 2']);
      expect(await titles('?since=2099-01-01T00:00:00Z')).toEqual([]);

      const first = (await api('GET', '/entries?limit=2')).json();
      expect(first.nextCursor).toEqual(expect.any(String));
      const second = (await api('GET', `/entries?limit=2&cursor=${first.nextCursor}`)).json();
      expect(second.items.map((e: { title: string }) => e.title)).toEqual(['Alpha 3', 'Alpha 2']);

      await ui('POST', `/api/entries/${all[0]!.id}/read`);
      await ui('POST', `/api/entries/${all[1]!.id}/read-later`, { value: true });
      expect(await titles('?state=read')).toEqual(['Alpha 1']);
      expect(await titles('?readLater=true')).toEqual(['Alpha 2']);
      expect((await api('GET', '/entries?state=kaputt')).statusCode).toBe(400);
    });

    it('does not change the read state', async () => {
      const id = (await api('GET', '/entries?limit=1')).json().items[0].id;
      await api('GET', `/entries/${id}`);
      await api('GET', '/entries');
      await api('GET', '/search?q=beta');
      expect((await ui('GET', `/api/entries/${id}`)).json().state).toBe('unread');
    });

    it('searches with markdown highlighted snippets', async () => {
      const res = (await api('GET', '/search?q=fett+beta')).json();
      expect(res.total).toBe(2);
      expect(res.items[0].snippet).toContain('**fett**');
      expect(res.items[0].content).toBeUndefined();
    });

    it('lists feeds and categories with unread counts', async () => {
      const feedsRes = (await api('GET', '/feeds')).json();
      expect(
        feedsRes.map((f: { title: string; unreadCount: number }) => [f.title, f.unreadCount]),
      ).toEqual([
        ['Alpha', 3],
        ['Beta', 2],
      ]);
      const cats = (await api('GET', '/categories')).json();
      expect(
        cats.map((c: { name: string; feedCount: number; unreadCount: number }) => [
          c.name,
          c.feedCount,
          c.unreadCount,
        ]),
      ).toEqual([
        ['Allgemein', 1, 3],
        ['B', 1, 2],
      ]);
    });
  });

  describe('writing', () => {
    it('stores AI results, shown in the app', async () => {
      const id = (await api('GET', '/entries?limit=1')).json().items[0].id;
      const res = await api('PUT', `/entries/${id}/ai`, {
        summary: 'Kurz gesagt: Beta.',
        tags: ['beta', 'test', 'beta', ' '],
        relevance: 87,
        model: 'claude-test',
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toMatchObject({
        summary: 'Kurz gesagt: Beta.',
        tags: ['beta', 'test'],
        relevance: 87,
        model: 'claude-test',
      });

      expect((await api('GET', `/entries/${id}`)).json().ai).toMatchObject({ relevance: 87 });
      expect((await ui('GET', `/api/entries/${id}`)).json().ai).toMatchObject({
        relevance: 87,
        model: 'claude-test',
      });
      const listed = (await ui('GET', '/api/entries?state=unread'))
        .json()
        .items.find((e: { id: number }) => e.id === id);
      expect(listed.aiRelevance).toBe(87);

      // Ersetzen
      await api('PUT', `/entries/${id}/ai`, {
        summary: 'Neu',
        tags: [],
        relevance: 10,
        model: 'm2',
      });
      expect((await api('GET', `/entries/${id}`)).json().ai).toMatchObject({
        summary: 'Neu',
        relevance: 10,
      });
      const events = t.database.sqlite
        .prepare("SELECT count(*) AS n FROM events WHERE type = 'ai.saved'")
        .get();
      expect(events).toEqual({ n: 2 });
    });

    it('validates AI results', async () => {
      const id = (await api('GET', '/entries?limit=1')).json().items[0].id;
      for (const payload of [
        { summary: 'x', tags: [], relevance: 101, model: 'm' },
        { summary: '', tags: [], relevance: 5, model: 'm' },
        { summary: 'x', tags: [], relevance: 5 },
        {
          summary: 'x',
          tags: Array.from({ length: 21 }, (_, i) => `t${i}`),
          relevance: 5,
          model: 'm',
        },
      ]) {
        expect(
          (await api('PUT', `/entries/${id}/ai`, payload)).statusCode,
          JSON.stringify(payload),
        ).toBe(400);
      }
      expect(
        (
          await api('PUT', '/entries/99999/ai', {
            summary: 'x',
            tags: [],
            relevance: 5,
            model: 'm',
          })
        ).statusCode,
      ).toBe(404);
    });

    it('rejects all other write requests', async () => {
      const id = (await api('GET', '/entries?limit=1')).json().items[0].id;
      for (const [method, url] of [
        ['POST', '/feeds'],
        ['POST', '/categories'],
        ['DELETE', `/entries/${id}`],
        ['PUT', `/entries/${id}`],
        ['PATCH', `/entries/${id}`],
        ['POST', `/entries/${id}/read`],
        ['DELETE', `/entries/${id}/ai`],
      ] as const) {
        const res = await api(method, url, {});
        expect(res.statusCode, `${method} ${url}`).toBe(405);
        expect(res.json().code).toBe('read_only');
      }
      expect((await ui('GET', `/api/entries/${id}`)).json().state).toBe('unread');
    });
  });

  it('isolates users', async () => {
    const id = (await api('GET', '/entries?limit=1')).json().items[0].id;
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    const bToken = (await ui('POST', '/api/tokens/api', undefined, b)).json().token;
    expect((await api('GET', '/entries', undefined, bToken)).json().items).toEqual([]);
    expect((await api('GET', '/feeds', undefined, bToken)).json()).toEqual([]);
    expect((await api('GET', `/entries/${id}`, undefined, bToken)).statusCode).toBe(404);
    expect(
      (
        await api(
          'PUT',
          `/entries/${id}/ai`,
          { summary: 'x', tags: [], relevance: 1, model: 'm' },
          bToken,
        )
      ).statusCode,
    ).toBe(404);
    expect((await api('GET', '/search?q=alpha', undefined, bToken)).json().total).toBe(0);
  });

  it('records api calls and rate limits per token', async () => {
    const limited = await createTestApp({ API_RATE_LIMIT: '3' });
    try {
      const c = await limited.login(ADMIN.username, ADMIN.password);
      const tok = (
        await limited.request({ method: 'POST', url: '/api/tokens/api', cookie: c })
      ).json().token;
      const call = () =>
        limited.app.inject({
          method: 'GET',
          url: '/api/v1/feeds',
          headers: { authorization: `Bearer ${tok}` },
        });
      for (let i = 0; i < 3; i++) expect((await call()).statusCode).toBe(200);
      const blocked = await call();
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().code).toBe('rate_limited');
      const events = limited.database.sqlite
        .prepare("SELECT meta FROM events WHERE type = 'api.call'")
        .all() as { meta: string }[];
      // Auch abgelehnte Aufrufe zählen für die Statistik.
      expect(events.map((e) => JSON.parse(e.meta).status)).toEqual([200, 200, 200, 429]);
      expect(JSON.parse(events[0]!.meta)).toMatchObject({ route: '/api/v1/feeds', method: 'GET' });
    } finally {
      await limited.close();
    }
  });
});
