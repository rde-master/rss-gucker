import { inArray, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { entries, events, settings } from '../src/db/schema.js';
import { runCleanup } from '../src/retention/cleanup.js';
import { addDays, localDay } from '../src/stats/aggregate.js';
import { RAW_EVENT_DAYS, runRollup } from '../src/stats/rollup.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

const rss = (name: string, n: number) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>${name}</title>${Array.from({ length: n }, (_, i) => `<item><guid>${name}${i}</guid><title>${name} ${i}</title></item>`).join('')}</channel></rss>`;

/** Mittag (lokale Zeit) vor n Tagen – fern von Tagesgrenzen. */
function noonDaysAgo(n: number, hour = 12): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, 0, 0, 0);
  return d;
}

describe('statistics', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let feedId: number;
  let today: string;

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/a.xml', send(rss('A', 10), 'application/rss+xml'));
    server.route('/b.xml', send(rss('B', 4), 'application/rss+xml'));
  });
  afterAll(() => server.close());

  const api = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
    c = cookie,
  ) => t.request({ method, url, cookie: c, ...(payload ? { payload } : {}) });
  const stats = async (query = `from=${addDays(today, -6)}&to=${today}`) => {
    const res = await api('GET', `/api/stats?${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const db = () => t.database.db;
  const moveEvents = (types: string[], at: Date) =>
    db().update(events).set({ createdAt: at }).where(inArray(events.type, types)).run();

  beforeEach(async () => {
    t = await createTestApp();
    cookie = await t.login(ADMIN.username, ADMIN.password);
    today = localDay(t.database.sqlite, new Date());
    const categoryId = (await api('GET', '/api/categories')).json()[0].id;
    feedId = (await api('POST', '/api/feeds', { url: `${server.url}/a.xml`, categoryId })).json()
      .id;

    // Verlauf: vor 3 Tagen 10 Einträge abgerufen, vor 2 Tagen 3 gesehen und 2 gelesen.
    db()
      .update(entries)
      .set({ fetchedAt: noonDaysAgo(3) })
      .run();
    moveEvents(['feed.fetch', 'feed.created', 'auth.login'], noonDaysAgo(3));
    const ids = db()
      .select({ id: entries.id })
      .from(entries)
      .orderBy(entries.id)
      .all()
      .map((e) => e.id);
    await api('POST', '/api/entries/seen', { ids: ids.slice(0, 3) });
    await api('POST', `/api/entries/${ids[3]}/read`);
    await api('POST', `/api/entries/${ids[4]}/read`);
    moveEvents(['entry.seen', 'entry.read'], noonDaysAgo(2, 21));
  });
  afterEach(() => t.close());

  it('reports KPIs, daily history, rankings and reading times', async () => {
    const s = await stats();
    expect(s.range).toMatchObject({ to: today, days: 7 });
    expect(s.kpis).toEqual({
      unreadNow: 5,
      fetched: 10,
      outcome: { read: 2, seen: 3, unseen: 5 },
      readRate: 0.2,
    });

    const day = (n: number) => s.daily.find((d: { day: string }) => d.day === addDays(today, -n));
    expect(day(3)).toMatchObject({ fetched: 10, seen: 0, read: 0 });
    expect(day(2)).toMatchObject({ fetched: 0, seen: 3, read: 2 });
    expect(s.daily).toHaveLength(7);

    expect(s.feeds).toEqual([
      expect.objectContaining({
        feedId,
        title: 'A',
        categoryName: 'Allgemein',
        fetched: 10,
        read: 2,
        seen: 3,
        unseen: 5,
        readRate: 0.2,
      }),
    ]);
    expect(s.categories).toEqual([
      expect.objectContaining({ name: 'Allgemein', fetched: 10, readRate: 0.2 }),
    ]);

    const weekday = (noonDaysAgo(2).getDay() + 6) % 7;
    expect(s.heatmap[weekday][21]).toBe(2);
    expect(s.heatmap.flat().reduce((a: number, b: number) => a + b, 0)).toBe(2);

    expect(s.health[0]).toMatchObject({ feedId, runs: 1, errors: 0, errorRate: 0 });
    expect(s.usage.logins).toBe(1);
  });

  it('keeps the numbers after the daily rollup and after entries are deleted', async () => {
    const before = await stats();

    expect(runRollup(t.database.sqlite)).toBeGreaterThanOrEqual(3);
    expect(await stats()).toEqual(before);

    // Alle Einträge löschen (Frist 1 Tag) – die Statistik bleibt.
    db().update(settings).set({ entryRetentionDays: 1 }).run();
    const result = await runCleanup(db(), t.app.ctx.images);
    expect(result.entriesDeleted).toBe(10);
    expect(db().select().from(entries).all()).toHaveLength(0);

    const after = await stats();
    expect(after.kpis).toEqual({ ...before.kpis, unreadNow: 0 });
    expect(after.daily).toEqual(before.daily);
    expect(after.feeds).toEqual(before.feeds);
    expect(after.heatmap).toEqual(before.heatmap);
    expect(after.activity.deleted).toBe(10);

    // Auch nach erneuter Verdichtung (idempotent)
    runRollup(t.database.sqlite);
    expect((await stats()).kpis).toEqual(after.kpis);
  });

  it('prunes old raw events but keeps the daily values', async () => {
    db()
      .insert(events)
      .values({ userId: 1, type: 'search.performed', createdAt: noonDaysAgo(RAW_EVENT_DAYS + 5) })
      .run();
    runRollup(t.database.sqlite);
    const old = db()
      .select()
      .from(events)
      .where(sql`${events.createdAt} < ${noonDaysAgo(RAW_EVENT_DAYS).getTime()}`)
      .all();
    expect(old).toHaveLength(0);
    const s = await stats(`from=${addDays(today, -(RAW_EVENT_DAYS + 6))}&to=${today}`);
    expect(s.usage.searches).toBe(1);
  });

  it('keeps outcomes of deleted feeds', async () => {
    await api('DELETE', `/api/feeds/${feedId}`);
    const s = await stats();
    expect(s.kpis.outcome).toEqual({ read: 2, seen: 3, unseen: 5 });
    expect(s.feeds[0]).toMatchObject({ title: 'Gelöschter Feed', fetched: 10, read: 2 });
    expect(s.health).toEqual([]);
  });

  it('counts errors, interfaces and notifications', async () => {
    const at = noonDaysAgo(1);
    const ev = (type: string, extra: object = {}) =>
      db()
        .insert(events)
        .values({ userId: 1, type, createdAt: at, ...extra })
        .run();
    ev('feed.fetch', { feedId, value: 0, meta: { ok: false, durationMs: 300 } });
    ev('feed.fetch', { feedId, value: 0, meta: { ok: true, durationMs: 100 } });
    ev('api.call');
    ev('api.call');
    ev('mcp.call');
    ev('widget.call');
    ev('ai.saved');
    ev('notification.sent', { value: 3, meta: { reasons: { feed: 2, keyword: 1 } } });
    ev('notification.failed', { value: 1, meta: { reasons: { ai: 1 } } });
    ev('view.opened', { meta: { view: 'overview' } });
    ev('view.opened', { meta: { view: 'later' } });
    ev('entry.fulltext', { feedId, value: 1 });
    ev('entry.fulltext', { feedId, value: 0 });

    const s = await stats();
    expect(s.health[0]).toMatchObject({ runs: 3, errors: 1, errorRate: 1 / 3, fulltextRate: 0.5 });
    const feed = (await api('GET', `/api/feeds/${feedId}`)).json();
    expect(feed.health).toMatchObject({ runs7d: 3, errors7d: 1 });
    expect(feed.health.lastNewEntryAt).not.toBeNull();
    expect(s.interfaces).toEqual({ api: 2, mcp: 1, widget: 1, aiSaved: 1 });
    expect(s.notifications).toEqual({
      sent: 1,
      entries: 3,
      failed: 1,
      byReason: { feed: 2, keyword: 1 },
    });
    expect(s.usage.views).toEqual({ overview: 1, later: 1 });
    expect(s.fulltext).toEqual({ ok: 1, total: 2 });

    runRollup(t.database.sqlite);
    const rolled = await stats();
    expect(rolled.interfaces).toEqual(s.interfaces);
    expect(rolled.notifications).toEqual(s.notifications);
    expect(rolled.health).toEqual(s.health);
  });

  it('isolates users and gives admins only system totals', async () => {
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    const sb = (await api('GET', '/api/stats', undefined, b)).json();
    expect(sb.kpis).toEqual({
      unreadNow: 0,
      fetched: 0,
      outcome: { read: 0, seen: 0, unseen: 0 },
      readRate: null,
    });
    expect(sb.feeds).toEqual([]);
    expect((await api('GET', '/api/stats/system', undefined, b)).statusCode).toBe(403);

    const sys = (await api('GET', '/api/stats/system')).json();
    expect(sys).toMatchObject({
      users: 2,
      activeUsers: 2,
      feeds: 1,
      entries: 10,
      fetch: { runs: 1, newEntries: 10 },
    });
    expect(sys.databaseBytes).toBeGreaterThan(0);
    expect(JSON.stringify(sys)).not.toMatch(/A 1|Allgemein/);
  });

  it('validates the range', async () => {
    expect((await api('GET', `/api/stats?from=${today}&to=${addDays(today, -1)}`)).statusCode).toBe(
      400,
    );
    expect((await api('GET', '/api/stats?from=kaputt')).statusCode).toBe(400);
    expect((await api('GET', `/api/stats?from=${addDays(today, -500)}`)).statusCode).toBe(400);
    const s = await stats(`from=${addDays(today, -2)}&to=${addDays(today, 5)}`);
    expect(s.range.to).toBe(today);
  });

  it('removes the statistics of deleted users', async () => {
    const id = await t.createUser('weg');
    db()
      .insert(events)
      .values({ userId: id, type: 'search.performed', createdAt: noonDaysAgo(2) })
      .run();
    runRollup(t.database.sqlite);
    expect(
      t.database.sqlite.prepare('SELECT count(*) n FROM stats_daily WHERE user_id = ?').get(id),
    ).toEqual({ n: 1 });
    await api('DELETE', `/api/admin/users/${id}`);
    expect(
      t.database.sqlite.prepare('SELECT count(*) n FROM stats_daily WHERE user_id = ?').get(id),
    ).toEqual({ n: 0 });
  });
});
