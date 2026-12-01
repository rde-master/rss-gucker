import type Database from 'better-sqlite3';
import { addDays, aggregateEvents, localDay, type StatRow } from './aggregate.js';

/** Rohereignisse werden nach dieser Zeit gelöscht (die Tageswerte bleiben). */
export const RAW_EVENT_DAYS = 30;
const META_KEY = 'stats_rollup_until';

export function rolledUpUntil(sqlite: Database.Database): string | null {
  const row = sqlite.prepare('SELECT value FROM system_meta WHERE key = ?').get(META_KEY) as
    { value: string } | undefined;
  return row?.value ?? null;
}

function writeRows(sqlite: Database.Database, rows: StatRow[]): void {
  const insert = sqlite.prepare(
    `INSERT INTO stats_daily (day, user_id, metric, feed_id, dim, value) VALUES (@day, @userId, @metric, @feedId, @dim, @value)
     ON CONFLICT (user_id, day, metric, feed_id, dim) DO UPDATE SET value = excluded.value`,
  );
  for (const r of rows) insert.run(r);
}

/**
 * Verdichtet alle abgeschlossenen Tage (bis gestern, lokale Zeit) in stats_daily.
 * Idempotent: ein Tag wird vollständig neu geschrieben. Danach werden alte
 * Rohereignisse gelöscht. Liefert die Zahl verdichteter Tage.
 */
export function runRollup(sqlite: Database.Database, now = new Date()): number {
  const yesterday = addDays(localDay(sqlite, now), -1);
  const done = rolledUpUntil(sqlite);
  let start: string | null = done ? addDays(done, 1) : null;
  if (!start) {
    const first = sqlite
      .prepare(`SELECT min(date(created_at / 1000, 'unixepoch', 'localtime')) AS d FROM events`)
      .get() as {
      d: string | null;
    };
    start = first.d;
  }
  let days = 0;
  if (start && start <= yesterday) {
    const rows = aggregateEvents(sqlite, start, yesterday);
    sqlite.transaction(() => {
      // Ereignisbasierte Kennzahlen neu schreiben; „outcome.*“ stammt aus Löschungen und bleibt.
      sqlite
        .prepare(
          `DELETE FROM stats_daily WHERE day BETWEEN ? AND ? AND metric NOT LIKE 'outcome.%'`,
        )
        .run(start, yesterday);
      writeRows(sqlite, rows);
      sqlite
        .prepare(
          `INSERT INTO system_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        )
        .run(META_KEY, yesterday);
    })();
    for (let d = start; d <= yesterday; d = addDays(d, 1)) days++;
  }
  sqlite
    .prepare('DELETE FROM events WHERE created_at < ?')
    .run(now.getTime() - RAW_EVENT_DAYS * 86_400_000);
  return days;
}

/**
 * Hält vor dem Löschen von Einträgen fest, wie sie ausgegangen sind (gelesen,
 * nur gesehen, nie angesehen) – je Abruftag und Feed. So bleibt die Lesequote
 * nach der Bereinigung erhalten.
 */
export function recordOutcomes(sqlite: Database.Database, where: string, params: unknown[]): void {
  sqlite
    .prepare(
      `INSERT INTO stats_daily (day, user_id, metric, feed_id, dim, value)
       SELECT date(fetched_at / 1000, 'unixepoch', 'localtime'), user_id, 'outcome.' || state, feed_id, '', count(*)
       FROM entries WHERE ${where}
       GROUP BY 1, 2, 3, 4
       ON CONFLICT (user_id, day, metric, feed_id, dim) DO UPDATE SET value = value + excluded.value`,
    )
    .run(...params);
}
