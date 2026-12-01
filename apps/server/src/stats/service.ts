import { statSync } from 'node:fs';
import type {
  CategoryStat,
  FeedHealth,
  FeedStat,
  Outcome,
  SystemStats,
  UserStats,
} from '@rss-gucker/shared';
import type { DatabaseHandle } from '../db/client.js';
import { badRequest } from '../lib/errors.js';
import { addDays, aggregateEvents, localDay, type StatRow } from './aggregate.js';
import { rolledUpUntil } from './rollup.js';

const DEFAULT_DAYS = 30;
const MAX_DAYS = 400;

export function resolveRange(
  database: DatabaseHandle,
  from?: string,
  to?: string,
  now = new Date(),
) {
  const today = localDay(database.sqlite, now);
  const end = to && to < today ? to : today;
  const start = from ?? addDays(end, -(DEFAULT_DAYS - 1));
  if (start > end) throw badRequest('Der Zeitraum ist ungültig');
  let days = 0;
  for (let d = start; d <= end; d = addDays(d, 1))
    if (++days > MAX_DAYS) throw badRequest(`Höchstens ${MAX_DAYS} Tage`);
  return { from: start, to: end, days };
}

/** Tageswerte des Zeitraums: verdichtete Tage aus stats_daily, der Rest live aus den Rohereignissen. */
export function collectRows(
  database: DatabaseHandle,
  from: string,
  to: string,
  userId?: number,
): StatRow[] {
  const { sqlite } = database;
  const rolled = rolledUpUntil(sqlite);
  const userFilter = userId === undefined ? '' : 'AND user_id = @userId';
  const select = `SELECT day, user_id AS userId, metric, feed_id AS feedId, dim, value FROM stats_daily`;
  const rows: StatRow[] = [];
  if (rolled && rolled >= from) {
    rows.push(
      ...(sqlite
        .prepare(
          `${select} WHERE day BETWEEN @from AND @to AND metric NOT LIKE 'outcome.%' ${userFilter}`,
        )
        .all({ from, to: rolled < to ? rolled : to, userId: userId ?? 0 }) as StatRow[]),
    );
  }
  // Ausgänge gelöschter Einträge (unabhängig von der Verdichtung)
  rows.push(
    ...(sqlite
      .prepare(
        `${select} WHERE day BETWEEN @from AND @to AND metric LIKE 'outcome.%' ${userFilter}`,
      )
      .all({ from, to, userId: userId ?? 0 }) as StatRow[]),
  );
  const liveFrom = rolled && addDays(rolled, 1) > from ? addDays(rolled, 1) : from;
  if (liveFrom <= to) rows.push(...aggregateEvents(sqlite, liveFrom, to, userId));
  return rows;
}

const sum = (rows: StatRow[], metric: string, pred: (r: StatRow) => boolean = () => true) =>
  rows.reduce((n, r) => (r.metric === metric && pred(r) ? n + r.value : n), 0);
const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);

export function userStats(
  database: DatabaseHandle,
  userId: number,
  range: { from: string; to: string; days: number },
): UserStats {
  const { sqlite } = database;
  const { from, to } = range;
  const rows = collectRows(database, from, to, userId);

  // Ausgang aller im Zeitraum abgerufenen Einträge: vorhandene live + gelöschte aus stats_daily
  const live = sqlite
    .prepare(
      `SELECT feed_id AS feedId, state, count(*) AS n FROM entries
       WHERE user_id = ? AND date(fetched_at / 1000, 'unixepoch', 'localtime') BETWEEN ? AND ?
       GROUP BY 1, 2`,
    )
    .all(userId, from, to) as { feedId: number; state: 'unread' | 'seen' | 'read'; n: number }[];
  const outcomeByFeed = new Map<number, Outcome>();
  const add = (feedId: number, state: string, n: number) => {
    const o = outcomeByFeed.get(feedId) ?? { read: 0, seen: 0, unseen: 0 };
    if (state === 'read') o.read += n;
    else if (state === 'seen') o.seen += n;
    else o.unseen += n;
    outcomeByFeed.set(feedId, o);
  };
  live.forEach((r) => add(r.feedId, r.state, r.n));
  rows
    .filter((r) => r.metric.startsWith('outcome.'))
    .forEach((r) => add(r.feedId, r.metric.slice(8), r.value));
  const total: Outcome = { read: 0, seen: 0, unseen: 0 };
  outcomeByFeed.forEach((o) => {
    total.read += o.read;
    total.seen += o.seen;
    total.unseen += o.unseen;
  });
  const outcomeTotal = (o: Outcome) => o.read + o.seen + o.unseen;

  // Tagesverlauf
  const daily: UserStats['daily'] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const onDay = (r: StatRow) => r.day === d;
    daily.push({
      day: d,
      fetched: sum(rows, 'entries.fetched', onDay),
      seen: sum(rows, 'entries.seen', onDay),
      read: sum(rows, 'entries.read', onDay),
    });
  }

  // Feeds und Kategorien (aktuelle Zuordnung; gelöschte Feeds gesammelt)
  const feedRows = sqlite
    .prepare(
      `SELECT f.id, coalesce(f.custom_title, f.title) AS title, f.category_id AS categoryId, c.name AS categoryName, c.color,
              f.paused, f.last_success_at AS lastSuccessAt, f.last_error AS lastError,
              (SELECT max(fetched_at) FROM entries e WHERE e.feed_id = f.id) AS lastFetchedEntry
       FROM feeds f JOIN categories c ON c.id = f.category_id WHERE f.user_id = ?`,
    )
    .all(userId) as {
    id: number;
    title: string;
    categoryId: number;
    categoryName: string;
    color: string;
    paused: number;
    lastSuccessAt: number | null;
    lastError: string | null;
    lastFetchedEntry: number | null;
  }[];
  const feedInfo = new Map(feedRows.map((f) => [f.id, f]));
  const feedIds = new Set<number>([...feedRows.map((f) => f.id), ...outcomeByFeed.keys()]);
  rows.forEach((r) => r.metric === 'entries.fetched' && r.feedId && feedIds.add(r.feedId));

  const feeds: FeedStat[] = [...feedIds].map((feedId) => {
    const info = feedInfo.get(feedId);
    const o = outcomeByFeed.get(feedId) ?? { read: 0, seen: 0, unseen: 0 };
    return {
      feedId,
      title: info?.title ?? 'Gelöschter Feed',
      categoryId: info?.categoryId ?? null,
      categoryName: info?.categoryName ?? 'Gelöscht',
      color: info?.color ?? '#a8a29e',
      fetched: sum(rows, 'entries.fetched', (r) => r.feedId === feedId),
      ...o,
      readRate: rate(o.read, outcomeTotal(o)),
    };
  });

  const catMap = new Map<string, CategoryStat>();
  for (const f of feeds) {
    const key = String(f.categoryId ?? 'x');
    const c = catMap.get(key) ?? {
      categoryId: f.categoryId,
      name: f.categoryName,
      color: f.color,
      fetched: 0,
      read: 0,
      seen: 0,
      unseen: 0,
      readRate: null,
    };
    c.fetched += f.fetched;
    c.read += f.read;
    c.seen += f.seen;
    c.unseen += f.unseen;
    catMap.set(key, c);
  }
  const categories = [...catMap.values()].map((c) => ({
    ...c,
    readRate: rate(c.read, outcomeTotal(c)),
  }));

  // Leseverhalten: Montag zuerst
  const heatmap = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const r of rows) {
    if (r.metric !== 'read.slot') continue;
    const [w, h] = r.dim.split('-').map(Number);
    heatmap[(w! + 6) % 7]![h!]! += r.value;
  }

  // Feed-Gesundheit (nur vorhandene Feeds)
  const lastNewByStats = new Map(
    (
      sqlite
        .prepare(
          `SELECT feed_id AS feedId, max(day) AS day FROM stats_daily WHERE user_id = ? AND metric = 'entries.fetched' AND value > 0 GROUP BY 1`,
        )
        .all(userId) as { feedId: number; day: string }[]
    ).map((r) => [r.feedId, r.day]),
  );
  const health: FeedHealth[] = feedRows.map((f) => {
    const runs = sum(rows, 'fetch.runs', (r) => r.feedId === f.id);
    const errors = sum(rows, 'fetch.errors', (r) => r.feedId === f.id);
    const duration = sum(rows, 'fetch.duration_ms', (r) => r.feedId === f.id);
    const ftTotal = sum(rows, 'fulltext.total', (r) => r.feedId === f.id);
    const statsDay = lastNewByStats.get(f.id);
    const candidates = [
      f.lastFetchedEntry,
      statsDay ? new Date(`${statsDay}T12:00:00`).getTime() : null,
    ].filter((x): x is number => typeof x === 'number');
    return {
      feedId: f.id,
      title: f.title,
      runs,
      errors,
      errorRate: rate(errors, runs),
      avgDurationMs: runs ? Math.round(duration / runs) : null,
      lastSuccessAt: f.lastSuccessAt ? new Date(f.lastSuccessAt).toISOString() : null,
      lastNewEntryAt: candidates.length ? new Date(Math.max(...candidates)).toISOString() : null,
      fulltextRate: rate(
        sum(rows, 'fulltext.ok', (r) => r.feedId === f.id),
        ftTotal,
      ),
      paused: !!f.paused,
      lastError: f.lastError,
    };
  });

  const views: Record<string, number> = {};
  const byReason: Record<string, number> = {};
  for (const r of rows) {
    if (r.metric === 'view') views[r.dim] = (views[r.dim] ?? 0) + r.value;
    if (r.metric === 'notify.reason') byReason[r.dim] = (byReason[r.dim] ?? 0) + r.value;
  }
  const unreadNow = (
    sqlite
      .prepare(`SELECT count(*) AS n FROM entries WHERE user_id = ? AND state = 'unread'`)
      .get(userId) as { n: number }
  ).n;
  const images = sqlite
    .prepare(
      `SELECT count(*) AS count, coalesce(sum(bytes), 0) AS bytes FROM images WHERE user_id = ?`,
    )
    .get(userId) as {
    count: number;
    bytes: number;
  };

  return {
    range,
    kpis: {
      unreadNow,
      fetched: sum(rows, 'entries.fetched'),
      outcome: total,
      readRate: rate(total.read, outcomeTotal(total)),
    },
    daily,
    feeds,
    categories,
    heatmap,
    health,
    activity: {
      unreadMarked: sum(rows, 'entries.unread_marked'),
      readLater: sum(rows, 'entries.read_later'),
      external: sum(rows, 'entries.external'),
      markAllRead: sum(rows, 'entries.mark_all_read'),
      deleted: sum(rows, 'entries.deleted'),
    },
    usage: {
      logins: sum(rows, 'auth.login'),
      loginsFailed: sum(rows, 'auth.login_failed'),
      searches: sum(rows, 'search'),
      views,
    },
    interfaces: {
      api: sum(rows, 'api.call'),
      mcp: sum(rows, 'mcp.call'),
      widget: sum(rows, 'widget.call'),
      aiSaved: sum(rows, 'ai.saved'),
    },
    notifications: {
      sent: sum(rows, 'notify.sent'),
      entries: sum(rows, 'notify.entries'),
      failed: sum(rows, 'notify.failed'),
      byReason,
    },
    fulltext: { ok: sum(rows, 'fulltext.ok'), total: sum(rows, 'fulltext.total') },
    images,
  };
}

/** Systemweite Werte für Admins – nur Summen, keine Inhalte anderer Nutzer. */
export function systemStats(
  database: DatabaseHandle,
  range: { from: string; to: string },
): SystemStats {
  const { sqlite } = database;
  const rows = collectRows(database, range.from, range.to);
  const one = <T>(sql: string) => sqlite.prepare(sql).get() as T;
  const pageBytes = one<{ n: number }>(
    'SELECT page_count * page_size AS n FROM pragma_page_count(), pragma_page_size()',
  ).n;
  let walBytes = 0;
  try {
    walBytes = statSync(`${database.path}-wal`).size;
  } catch {
    /* keine WAL-Datei */
  }
  return {
    range,
    users: one<{ n: number }>('SELECT count(*) AS n FROM users').n,
    activeUsers: one<{ n: number }>('SELECT count(*) AS n FROM users WHERE disabled = 0').n,
    feeds: one<{ n: number }>('SELECT count(*) AS n FROM feeds').n,
    entries: one<{ n: number }>('SELECT count(*) AS n FROM entries').n,
    databaseBytes: pageBytes + walBytes,
    images: one<{ count: number; bytes: number }>(
      'SELECT count(*) AS count, coalesce(sum(bytes), 0) AS bytes FROM images',
    ),
    fetch: {
      runs: sum(rows, 'fetch.runs'),
      errors: sum(rows, 'fetch.errors'),
      newEntries: sum(rows, 'entries.fetched'),
    },
    logins: sum(rows, 'auth.login'),
    loginsFailed: sum(rows, 'auth.login_failed'),
    apiCalls: sum(rows, 'api.call'),
    mcpCalls: sum(rows, 'mcp.call'),
    rawEvents: one<{ n: number }>('SELECT count(*) AS n FROM events').n,
    rolledUpUntil: rolledUpUntil(sqlite),
  };
}
