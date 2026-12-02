import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { feeds } from '../src/db/schema.js';
import { matchesFilters } from '../src/feeds/filters.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { testHttpClient } from './helpers.js';
import { startTestServer, type TestServer } from './test-server.js';

describe('matchesFilters', () => {
  const entry = (title: string, summaryText: string | null = null) => ({ title, summaryText });

  it('matches title prefixes and substrings, ignoring case and surrounding spaces', () => {
    const prefix = [{ field: 'title', match: 'prefix', value: 'Anzeige:' }] as const;
    expect(matchesFilters(prefix, entry('Anzeige: Günstige Laptops'))).toBe(true);
    expect(matchesFilters(prefix, entry('  ANZEIGE: Günstige Laptops'))).toBe(true);
    expect(matchesFilters(prefix, entry('Keine Anzeige: Nachricht'))).toBe(false);

    const contains = [{ field: 'title', match: 'contains', value: 'deal' }] as const;
    expect(matchesFilters(contains, entry('Bester Deal der Woche'))).toBe(true);
    expect(matchesFilters(contains, entry('Neue Version', 'Ein Deal im Text'))).toBe(false);
  });

  it('checks title or summary for text rules', () => {
    const rules = [{ field: 'text', match: 'contains', value: 'Gutschein' }] as const;
    expect(matchesFilters(rules, entry('Neue Version', 'Mit Gutschein-Code sparen'))).toBe(true);
    expect(matchesFilters(rules, entry('Gutschein des Tages'))).toBe(true);
    expect(matchesFilters(rules, entry('Neue Version', 'Nur Technik'))).toBe(false);
    expect(matchesFilters([], entry('Anzeige: x'))).toBe(false);
  });
});

const USER_KEY = 'u'.repeat(30);
const APP_TOKEN = 'a'.repeat(30);

describe('feed filters', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let feedId: number;
  let sent: Record<string, string>[];
  let items: { guid: string; title: string; text?: string }[];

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
    server.route('/feed.xml', (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      res.end(
        `<?xml version="1.0"?><rss version="2.0"><channel><title>Technik</title>${items
          .map(
            (i) =>
              `<item><guid>${i.guid}</guid><title>${i.title}</title><link>https://n.example/${i.guid}</link><description>${i.text ?? ''}</description></item>`,
          )
          .join('')}</channel></rss>`,
      );
    });
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    sent = [];
    items = [
      { guid: 'a', title: 'Neue Grafikkarte vorgestellt' },
      { guid: 'b', title: 'Anzeige: Günstige Laptops' },
      { guid: 'c', title: 'Sicherheitslücke geschlossen', text: 'Jetzt mit Gutschein-Code' },
    ];
    t = await createTestApp({}, testHttpClient(), { pushoverBaseUrl: `${server.url}/1` });
    cookie = await t.login(ADMIN.username, ADMIN.password);
    const categoryId = (await api('GET', '/api/categories')).json()[0].id;
    feedId = (
      await api('POST', '/api/feeds', { url: `${server.url}/feed.xml`, categoryId, notify: true })
    ).json().id;
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    t.request({ method, url, cookie, ...(payload ? { payload } : {}) });
  const titles = async (query = '') =>
    (await api('GET', `/api/entries${query}`))
      .json()
      .items.map((e: { title: string }) => e.title)
      .sort();
  const setFilters = (filters: object[]) => api('PATCH', `/api/feeds/${feedId}`, { filters });
  const anzeige = { field: 'title', match: 'prefix', value: 'anzeige:' };
  const gutschein = { field: 'text', match: 'contains', value: 'Gutschein' };

  it('hides matching entries retroactively and shows them under "filtered"', async () => {
    expect(await titles()).toHaveLength(3);
    const res = await setFilters([anzeige, gutschein]);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ filters: [anzeige, gutschein], filteredCount: 2 });

    expect(await titles()).toEqual(['Neue Grafikkarte vorgestellt']);
    expect(await titles('?state=unread')).toEqual(['Neue Grafikkarte vorgestellt']);
    expect(await titles(`?feedId=${feedId}`)).toEqual(['Neue Grafikkarte vorgestellt']);
    const filtered = (await api('GET', '/api/entries?filtered=true')).json().items;
    expect(filtered.map((e: { title: string }) => e.title).sort()).toEqual([
      'Anzeige: Günstige Laptops',
      'Sicherheitslücke geschlossen',
    ]);
    expect(filtered.every((e: { filtered: boolean }) => e.filtered)).toBe(true);

    const counts = (await api('GET', '/api/entries/counts')).json();
    expect(counts).toMatchObject({ unread: 1, filtered: 2 });

    // Suche findet gefilterte Einträge weiterhin (gekennzeichnet).
    const hits = (await api('GET', '/api/search?q=Laptops')).json().items;
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ filtered: true });

    // Regel entfernen: Einträge erscheinen wieder.
    expect((await setFilters([gutschein])).json().filteredCount).toBe(1);
    expect(await titles()).toEqual(['Anzeige: Günstige Laptops', 'Neue Grafikkarte vorgestellt']);
    expect((await setFilters([])).json().filteredCount).toBe(0);
    expect(await titles()).toHaveLength(3);
  });

  it('keeps filtered entries out of "mark all read" but shows bookmarked ones under read later', async () => {
    await setFilters([anzeige]);
    const ad = (await api('GET', '/api/entries?filtered=true')).json().items[0];
    const { snapshotId } = (await api('GET', '/api/entries')).json();
    await api('POST', '/api/entries/mark-all-read', { maxId: snapshotId });
    expect((await api('GET', `/api/entries/${ad.id}`)).json().state).toBe('unread');

    await api('POST', `/api/entries/${ad.id}/read-later`, { value: true });
    expect(await titles('?readLater=true')).toEqual(['Anzeige: Günstige Laptops']);
  });

  it('filters new entries on fetch and does not notify about them', async () => {
    await api('PATCH', '/api/notifications/settings', {
      pushoverUserKey: USER_KEY,
      pushoverAppToken: APP_TOKEN,
    });
    await setFilters([anzeige]);
    items.push(
      { guid: 'd', title: 'Anzeige: Smartphone-Angebot' },
      { guid: 'e', title: 'Prozessor-Test' },
    );
    t.database.db
      .update(feeds)
      .set({ nextFetchAt: new Date(0), etag: null, lastModified: null })
      .run();
    await t.app.scheduler.tick();

    expect(await titles('?filtered=true')).toEqual([
      'Anzeige: Günstige Laptops',
      'Anzeige: Smartphone-Angebot',
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.message).toContain('Prozessor-Test');
    expect(sent[0]!.message).not.toContain('Smartphone');
  });

  it('validates rules and hides filtered entries from the public API', async () => {
    expect((await setFilters([{ field: 'title', match: 'prefix', value: '  ' }])).statusCode).toBe(
      400,
    );
    expect((await setFilters([{ field: 'link', match: 'prefix', value: 'x' }])).statusCode).toBe(
      400,
    );
    expect((await setFilters(Array.from({ length: 51 }, () => anzeige))).statusCode).toBe(400);

    await setFilters([anzeige]);
    const token = (await api('POST', '/api/tokens/api')).json().token;
    const v1 = (url: string) =>
      t.app.inject({
        method: 'GET',
        url: `/api/v1${url}`,
        headers: { authorization: `Bearer ${token}` },
      });
    const listed = (await v1('/entries')).json().items;
    expect(listed).toHaveLength(2);
    expect(listed.every((e: { filtered: boolean }) => !e.filtered)).toBe(true);
    const feed = (await v1('/feeds')).json().find((f: { id: number }) => f.id === feedId);
    expect(feed.unreadCount).toBe(2);
  });
});
