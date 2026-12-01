import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

const rss = (name: string, n: number) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>${name}</title>${Array.from({ length: n }, (_, i) => `<item><guid>${name}${i}</guid><title>${name} ${i}</title></item>`).join('')}</channel></rss>`;

describe('widgets', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let catA: number;
  let catB: number;
  let feedB: number;
  let widgetToken: string;

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/a.xml', send(rss('A', 5), 'application/rss+xml'));
    server.route('/b.xml', send(rss('B', 3), 'application/rss+xml'));
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    t = await createTestApp({ WIDGET_RATE_LIMIT: '1000' });
    cookie = await t.login(ADMIN.username, ADMIN.password);
    catA = (await ui('GET', '/api/categories')).json()[0].id;
    catB = (await ui('POST', '/api/categories', { name: 'B', color: '#22c55e' })).json().id;
    await ui('POST', '/api/feeds', { url: `${server.url}/a.xml`, categoryId: catA });
    feedB = (
      await ui('POST', '/api/feeds', { url: `${server.url}/b.xml`, categoryId: catB })
    ).json().id;
    widgetToken = (await ui('POST', '/api/tokens/widget')).json().token;
  });
  afterEach(() => t.close());

  const ui = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
    c = cookie,
  ) => t.request({ method, url, cookie: c, ...(payload ? { payload } : {}) });
  const widget = (extra: object = {}) => ({
    name: 'Handy',
    filterType: 'all',
    filterId: null,
    label: 'Ungelesen',
    size: 'small',
    backgroundColor: '#111111',
    textColor: '#FFFFFF',
    accentColor: '#f97316',
    ...extra,
  });
  const count = (id: number, token: string | null = widgetToken) =>
    t.app.inject({
      method: 'GET',
      url: `/api/widget/${id}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });

  it('creates, updates, lists and deletes widget configurations', async () => {
    const created = (await ui('POST', '/api/widgets', widget())).json();
    expect(created).toMatchObject({
      name: 'Handy',
      filterName: 'Alle Feeds',
      textColor: '#ffffff',
      size: 'small',
    });
    const updated = (
      await ui(
        'PUT',
        `/api/widgets/${created.id}`,
        widget({ filterType: 'category', filterId: catB, size: 'medium' }),
      )
    ).json();
    expect(updated).toMatchObject({
      filterType: 'category',
      filterId: catB,
      filterName: 'B',
      size: 'medium',
    });
    expect((await ui('GET', '/api/widgets')).json()).toHaveLength(1);
    expect((await ui('DELETE', `/api/widgets/${created.id}`)).statusCode).toBe(204);
    expect((await ui('GET', '/api/widgets')).json()).toEqual([]);
  });

  it('validates the configuration', async () => {
    expect(
      (await ui('POST', '/api/widgets', widget({ filterType: 'category', filterId: null })))
        .statusCode,
    ).toBe(400);
    expect(
      (await ui('POST', '/api/widgets', widget({ filterType: 'all', filterId: catA }))).statusCode,
    ).toBe(400);
    expect((await ui('POST', '/api/widgets', widget({ backgroundColor: 'rot' }))).statusCode).toBe(
      400,
    );
    expect(
      (await ui('POST', '/api/widgets', widget({ filterType: 'feed', filterId: 9999 }))).json()
        .error,
    ).toBe('Diesen Feed gibt es nicht');
  });

  it('counts unread entries for all, a category or a feed', async () => {
    const all = (await ui('POST', '/api/widgets', widget())).json().id;
    const cat = (
      await ui(
        'POST',
        '/api/widgets',
        widget({ filterType: 'category', filterId: catA, label: 'A' }),
      )
    ).json().id;
    const feed = (
      await ui('POST', '/api/widgets', widget({ filterType: 'feed', filterId: feedB }))
    ).json().id;

    expect((await count(all)).json()).toMatchObject({
      count: 8,
      label: 'Ungelesen',
      filterName: 'Alle Feeds',
    });
    expect((await count(cat)).json()).toMatchObject({
      count: 5,
      label: 'A',
      filterName: 'Allgemein',
    });
    expect((await count(feed)).json()).toMatchObject({ count: 3, filterName: 'B' });

    const anEntry = (await ui('GET', '/api/entries?state=unread&limit=1')).json().items[0];
    await ui('POST', `/api/entries/${anEntry.id}/read`);
    expect((await count(all)).json().count).toBe(7);
    expect((await ui('GET', `/api/widgets/${all}/count`)).json().count).toBe(7); // Vorschau
    expect((await count(all)).headers['cache-control']).toBe('no-store');
  });

  it('accepts only the widget token on the counter, and the widget token nowhere else', async () => {
    const id = (await ui('POST', '/api/widgets', widget())).json().id;
    const apiToken = (await ui('POST', '/api/tokens/api')).json().token;
    expect((await count(id, null)).statusCode).toBe(401);
    expect((await count(id, apiToken)).statusCode).toBe(401);
    expect(
      (await t.app.inject({ method: 'GET', url: `/api/widget/${id}`, headers: { cookie } }))
        .statusCode,
    ).toBe(401);

    const auth = { authorization: `Bearer ${widgetToken}` };
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/v1/entries', headers: auth })).statusCode,
    ).toBe(401);
    expect(
      (await t.app.inject({ method: 'GET', url: '/api/entries', headers: auth })).statusCode,
    ).toBe(401);
    expect(
      (await t.app.inject({ method: 'POST', url: '/mcp', headers: auth, payload: {} })).statusCode,
    ).toBe(401);
    expect(
      (await t.app.inject({ method: 'GET', url: `/api/widgets/${id}/count`, headers: auth }))
        .statusCode,
    ).toBe(401);
  });

  it('isolates users', async () => {
    const id = (await ui('POST', '/api/widgets', widget())).json().id;
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    const bToken = (await ui('POST', '/api/tokens/widget', undefined, b)).json().token;
    expect((await count(id, bToken)).statusCode).toBe(404);
    expect((await ui('GET', '/api/widgets', undefined, b)).json()).toEqual([]);
    expect((await ui('PUT', `/api/widgets/${id}`, widget(), b)).statusCode).toBe(404);
    expect(
      (await ui('POST', '/api/widgets', widget({ filterType: 'category', filterId: catA }), b))
        .statusCode,
    ).toBe(400);
  });

  it('records calls and rate limits per token', async () => {
    const limited = await createTestApp({ WIDGET_RATE_LIMIT: '2' });
    try {
      const c = await limited.login(ADMIN.username, ADMIN.password);
      const tok = (
        await limited.request({ method: 'POST', url: '/api/tokens/widget', cookie: c })
      ).json().token;
      const id = (
        await limited.request({ method: 'POST', url: '/api/widgets', cookie: c, payload: widget() })
      ).json().id;
      const call = () =>
        limited.app.inject({
          method: 'GET',
          url: `/api/widget/${id}`,
          headers: { authorization: `Bearer ${tok}` },
        });
      expect((await call()).statusCode).toBe(200);
      expect((await call()).statusCode).toBe(200);
      expect((await call()).statusCode).toBe(429);
      expect(
        limited.database.sqlite
          .prepare("SELECT count(*) n FROM events WHERE type = 'widget.call'")
          .get(),
      ).toEqual({ n: 2 });
    } finally {
      await limited.close();
    }
  });
});
