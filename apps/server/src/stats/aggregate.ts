import type Database from 'better-sqlite3';

/** Eine Kennzahl eines Tages. userId 0 = systemweit, feedId 0 = ohne Feed. */
export interface StatRow {
  day: string;
  userId: number;
  metric: string;
  feedId: number;
  dim: string;
  value: number;
}

const DAY = `date(created_at / 1000, 'unixepoch', 'localtime')`;

/**
 * Abbildung der Rohereignisse auf Kennzahlen. Jede Zeile: Kennzahl, Ereignistyp,
 * Wert-Ausdruck, Aufteilung (dim) und ob der Feed übernommen wird.
 */
const MAPPINGS: {
  metric: string;
  type: string;
  value: string;
  dim?: string;
  byFeed?: boolean;
  where?: string;
}[] = [
  { metric: 'fetch.runs', type: 'feed.fetch', value: 'count(*)', byFeed: true },
  {
    metric: 'fetch.errors',
    type: 'feed.fetch',
    value: "sum(json_extract(meta, '$.ok') = 0)",
    byFeed: true,
  },
  {
    metric: 'fetch.duration_ms',
    type: 'feed.fetch',
    value: "coalesce(sum(json_extract(meta, '$.durationMs')), 0)",
    byFeed: true,
  },
  { metric: 'entries.fetched', type: 'feed.fetch', value: 'coalesce(sum(value), 0)', byFeed: true },
  { metric: 'entries.seen', type: 'entry.seen', value: 'coalesce(sum(value), 0)', byFeed: true },
  { metric: 'entries.read', type: 'entry.read', value: 'count(*)', byFeed: true },
  {
    metric: 'read.slot',
    type: 'entry.read',
    value: 'count(*)',
    dim: `strftime('%w-%H', created_at / 1000, 'unixepoch', 'localtime')`,
  },
  { metric: 'entries.unread_marked', type: 'entry.unread', value: 'count(*)', byFeed: true },
  {
    metric: 'entries.read_later',
    type: 'entry.read_later',
    value: 'count(*)',
    byFeed: true,
    where: 'value = 1',
  },
  { metric: 'entries.external', type: 'entry.external_open', value: 'count(*)', byFeed: true },
  {
    metric: 'entries.mark_all_read',
    type: 'entry.mark_all_read',
    value: 'coalesce(sum(value), 0)',
  },
  { metric: 'entries.deleted', type: 'entry.deleted', value: 'coalesce(sum(value), 0)' },
  { metric: 'fulltext.total', type: 'entry.fulltext', value: 'count(*)', byFeed: true },
  { metric: 'fulltext.ok', type: 'entry.fulltext', value: 'coalesce(sum(value), 0)', byFeed: true },
  { metric: 'images.deleted', type: 'image.deleted', value: 'coalesce(sum(value), 0)' },
  { metric: 'auth.login', type: 'auth.login', value: 'count(*)' },
  { metric: 'auth.login_failed', type: 'auth.login_failed', value: 'count(*)' },
  { metric: 'search', type: 'search.performed', value: 'count(*)' },
  {
    metric: 'view',
    type: 'view.opened',
    value: 'count(*)',
    dim: "coalesce(json_extract(meta, '$.view'), '')",
  },
  { metric: 'api.call', type: 'api.call', value: 'count(*)' },
  { metric: 'mcp.call', type: 'mcp.call', value: 'count(*)' },
  { metric: 'widget.call', type: 'widget.call', value: 'count(*)' },
  { metric: 'ai.saved', type: 'ai.saved', value: 'count(*)' },
  { metric: 'notify.sent', type: 'notification.sent', value: 'count(*)' },
  { metric: 'notify.entries', type: 'notification.sent', value: 'coalesce(sum(value), 0)' },
  { metric: 'notify.failed', type: 'notification.failed', value: 'count(*)' },
];

/** Verdichtet alle Rohereignisse der angegebenen Tage (lokale Zeit) zu Kennzahlen. */
export function aggregateEvents(
  sqlite: Database.Database,
  fromDay: string,
  toDay: string,
  userId?: number,
): StatRow[] {
  const rows: StatRow[] = [];
  const userFilter = userId === undefined ? '' : 'AND coalesce(user_id, 0) = @userId';
  // Grobe Vorauswahl über den Index, genaue Tagesgrenze über die lokale Zeit.
  const params = { fromDay, toDay, userId: userId ?? 0 };
  const base = `FROM events WHERE created_at >= (strftime('%s', @fromDay) - 86400) * 1000
    AND created_at < (strftime('%s', @toDay) + 2 * 86400) * 1000
    AND ${DAY} BETWEEN @fromDay AND @toDay ${userFilter}`;

  for (const m of MAPPINGS) {
    const feed = m.byFeed ? 'coalesce(feed_id, 0)' : '0';
    const dim = m.dim ?? "''";
    const sql = `SELECT ${DAY} AS day, coalesce(user_id, 0) AS userId, ${feed} AS feedId, ${dim} AS dim, ${m.value} AS value
      ${base} AND type = '${m.type}' ${m.where ? `AND ${m.where}` : ''}
      GROUP BY 1, 2, 3, 4`;
    for (const r of sqlite.prepare(sql).all(params) as Omit<StatRow, 'metric'>[]) {
      if (r.value) rows.push({ ...r, metric: m.metric, dim: String(r.dim ?? '') });
    }
  }

  // Benachrichtigungen je Auslöser (feed, keyword, ai, test)
  const reasonRows = sqlite
    .prepare(
      `SELECT date(e.created_at / 1000, 'unixepoch', 'localtime') AS day, coalesce(e.user_id, 0) AS userId, j.key AS dim, sum(j.value) AS value
       FROM events e, json_each(json_extract(e.meta, '$.reasons')) j
       WHERE e.type = 'notification.sent'
         AND e.created_at >= (strftime('%s', @fromDay) - 86400) * 1000
         AND e.created_at < (strftime('%s', @toDay) + 2 * 86400) * 1000
         AND date(e.created_at / 1000, 'unixepoch', 'localtime') BETWEEN @fromDay AND @toDay
         ${userId === undefined ? '' : 'AND coalesce(e.user_id, 0) = @userId'}
       GROUP BY 1, 2, 3`,
    )
    .all(params) as Omit<StatRow, 'metric' | 'feedId'>[];
  for (const r of reasonRows) rows.push({ ...r, metric: 'notify.reason', feedId: 0 });
  return rows;
}

export function localDay(sqlite: Database.Database, at: Date): string {
  return (
    sqlite.prepare(`SELECT date(? / 1000, 'unixepoch', 'localtime') AS d`).get(at.getTime()) as {
      d: string;
    }
  ).d;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
