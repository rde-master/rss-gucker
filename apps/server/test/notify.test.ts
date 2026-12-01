import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { entries, feeds, settings } from '../src/db/schema.js';
import { buildMessage, matchesKeywords } from '../src/notify/message.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { testHttpClient } from './helpers.js';
import { startTestServer, type TestServer } from './test-server.js';

const USER_KEY = 'u'.repeat(30);
const APP_TOKEN = 'a'.repeat(30);

describe('pushover notifications', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let sent: Record<string, string>[];
  let pushoverStatus: number;
  let items: { guid: string; title: string; text?: string }[];

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/1/messages.json', (req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const form = Object.fromEntries(new URLSearchParams(body));
        sent.push(form);
        res.writeHead(pushoverStatus, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify(
            pushoverStatus === 200
              ? { status: 1 }
              : { status: 0, errors: ['application token is invalid'] },
          ),
        );
      });
    });
    server.route('/feed.xml', (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/rss+xml' });
      res.end(
        `<?xml version="1.0"?><rss version="2.0"><channel><title>Nachrichten</title>${items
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
    pushoverStatus = 200;
    items = [{ guid: 'alt', title: 'Alte Meldung' }];
    t = await createTestApp({ PUBLIC_URL: 'https://rss.example.com/' }, testHttpClient(), {
      pushoverBaseUrl: `${server.url}/1`,
    });
    cookie = await t.login(ADMIN.username, ADMIN.password);
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    t.request({ method, url, cookie, ...(payload ? { payload } : {}) });
  const configure = (extra: object = {}) =>
    api('PATCH', '/api/notifications/settings', {
      pushoverUserKey: USER_KEY,
      pushoverAppToken: APP_TOKEN,
      ...extra,
    });
  async function addFeed(notify = false) {
    const categoryId = (await api('GET', '/api/categories')).json()[0].id;
    const feed = (
      await api('POST', '/api/feeds', { url: `${server.url}/feed.xml`, categoryId, notify })
    ).json();
    return feed.id as number;
  }
  async function fetchDue() {
    t.database.db
      .update(feeds)
      .set({ nextFetchAt: new Date(0), etag: null, lastModified: null })
      .run();
    await t.app.scheduler.tick();
  }

  it('stores credentials without ever returning the app token', async () => {
    expect((await api('GET', '/api/notifications/settings')).json()).toMatchObject({
      configured: false,
      pushoverAppTokenSet: false,
    });
    const res = (await configure({ keywords: 'Rakete\nMond' })).json();
    expect(res).toEqual({
      pushoverUserKey: USER_KEY,
      pushoverAppTokenSet: true,
      configured: true,
      keywords: 'Rakete\nMond',
      aiEnabled: false,
      aiThreshold: 80,
    });
    expect(JSON.stringify(res)).not.toContain(APP_TOKEN);
    expect(
      (await api('PATCH', '/api/notifications/settings', { pushoverUserKey: 'zu-kurz' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await api('PATCH', '/api/notifications/settings', { aiThreshold: 101 })).statusCode,
    ).toBe(400);
  });

  it('sends a test message and reports errors', async () => {
    expect((await api('POST', '/api/notifications/test')).json()).toMatchObject({
      ok: false,
      error: expect.stringContaining('zuerst'),
    });
    await configure();
    expect((await api('POST', '/api/notifications/test')).json()).toEqual({
      ok: true,
      error: null,
    });
    expect(sent[0]).toMatchObject({
      token: APP_TOKEN,
      user: USER_KEY,
      title: 'RSS Gucker',
      url: 'https://rss.example.com',
    });

    pushoverStatus = 400;
    const failed = (await api('POST', '/api/notifications/test')).json();
    expect(failed).toEqual({ ok: false, error: 'Pushover lehnt ab: application token is invalid' });
    const log = (await api('GET', '/api/notifications/log')).json();
    expect(log.map((l: { ok: boolean }) => l.ok)).toEqual([false, true]);
    expect(log[1].reasons).toEqual({ test: 1 });
  });

  it('notifies new entries of feeds with the switch on, bundled per fetch run, once per entry', async () => {
    await configure();
    await addFeed(true);
    expect(sent).toHaveLength(0); // Erstimport meldet nichts

    items = [...items, { guid: 'n1', title: 'Neu Eins' }, { guid: 'n2', title: 'Neu Zwei' }];
    await fetchDue();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: '2 neue Treffer', url: 'https://rss.example.com' });
    expect(sent[0]!.message).toBe('• Neu Eins (Nachrichten)\n• Neu Zwei (Nachrichten)');

    await fetchDue();
    expect(sent).toHaveLength(1); // keine neuen Einträge, keine Wiederholung

    items = [...items, { guid: 'n3', title: 'Neu Drei' }];
    await api('POST', `/api/feeds/${t.database.db.select().from(feeds).get()!.id}/refresh`);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({
      title: 'Nachrichten',
      message: 'Neu Drei',
      url: 'https://n.example/n3',
      url_title: 'Artikel öffnen',
    });

    const events = t.database.sqlite
      .prepare("SELECT value, meta FROM events WHERE type = 'notification.sent'")
      .all() as { value: number; meta: string }[];
    expect(events.map((e) => [e.value, JSON.parse(e.meta).reasons])).toEqual([
      [2, { feed: 2 }],
      [1, { feed: 1 }],
    ]);
  });

  it('notifies keyword matches across all feeds', async () => {
    await configure({ keywords: 'rakete\n  \nX' });
    await addFeed(false);
    items = [
      ...items,
      { guid: 'k1', title: 'Neue RAKETE gestartet' },
      { guid: 'k2', title: 'Wetter', text: 'Heute startet eine Rakete' },
      { guid: 'k3', title: 'Sport' },
    ];
    await fetchDue();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.title).toBe('2 neue Treffer');
    expect(sent[0]!.message).toContain('Neue RAKETE gestartet');
    expect(sent[0]!.message).not.toContain('Sport');
  });

  it('notifies when the AI relevance reaches the threshold, if enabled', async () => {
    await configure({ aiEnabled: false, aiThreshold: 70 });
    await addFeed(false);
    const token = (await api('POST', '/api/tokens/api')).json().token;
    const low = t.database.db.select().from(entries).get()!.id;
    const put = (id: number, relevance: number) =>
      t.app.inject({
        method: 'PUT',
        url: `/api/v1/entries/${id}/ai`,
        headers: { authorization: `Bearer ${token}` },
        payload: { summary: 's', tags: [], relevance, model: 'm' },
      });

    await put(low, 95);
    await t.app.ctx.notifier.flush();
    expect(sent).toHaveLength(0); // ausgeschaltet

    await configure({ aiEnabled: true, aiThreshold: 70 });
    await put(low, 69);
    await t.app.ctx.notifier.flush();
    expect(sent).toHaveLength(0); // unter dem Schwellwert

    await put(low, 70);
    await t.app.ctx.notifier.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: 'Nachrichten', message: 'Alte Meldung' });
    const log = (await api('GET', '/api/notifications/log')).json();
    expect(log[0].reasons).toEqual({ ai: 1 });
  });

  it('sends nothing without credentials and keeps entries notifiable after a failure', async () => {
    await addFeed(true);
    items = [...items, { guid: 'x1', title: 'Ohne Zugang' }];
    await fetchDue();
    expect(sent).toHaveLength(0);

    await configure();
    pushoverStatus = 500;
    items = [...items, { guid: 'x2', title: 'Fehlversuch' }];
    await fetchDue();
    expect(sent).toHaveLength(1);
    const failed = t.database.db
      .select()
      .from(entries)
      .where(eq(entries.title, 'Fehlversuch'))
      .get()!;
    expect(failed.notifiedAt).toBeNull();
    expect(
      t.database.sqlite
        .prepare("SELECT count(*) n FROM events WHERE type = 'notification.failed'")
        .get(),
    ).toEqual({ n: 1 });
  });

  it('does not notify disabled users', async () => {
    await configure();
    await addFeed(true);
    t.database.db.update(settings).set({ pushoverAppToken: null }).run();
    items = [...items, { guid: 'd1', title: 'Gesperrt' }];
    await fetchDue();
    expect(sent).toHaveLength(0);
  });
});

describe('message building', () => {
  const hit = (n: number) => ({
    entryId: n,
    title: `Titel ${n}`,
    link: `https://x/${n}`,
    feedTitle: 'Feed',
    reason: 'feed' as const,
  });

  it('limits long bundles', () => {
    const msg = buildMessage(
      Array.from({ length: 13 }, (_, i) => hit(i + 1)),
      undefined,
    );
    expect(msg.title).toBe('13 neue Treffer');
    expect(msg.message.split('\n')).toHaveLength(11);
    expect(msg.message).toContain('… und 3 weitere');
    expect(msg.url).toBeUndefined();
  });

  it('matches keywords case-insensitively and ignores short ones', () => {
    expect(matchesKeywords('Der Bundestag', 'bundestag')).toBe(true);
    expect(matchesKeywords('Der Bundestag', 'x\nb')).toBe(false);
    expect(matchesKeywords('egal', '')).toBe(false);
  });
});
