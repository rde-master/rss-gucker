import {
  SNIPPET_MARK_END,
  SNIPPET_MARK_START,
  type SearchHit,
  type SearchResult,
} from '@rss-gucker/shared';
import type { z } from 'zod';
import type { searchQuerySchema } from '@rss-gucker/shared';
import type { DatabaseHandle } from '../db/client.js';
import { loadEntries } from '../entries/service.js';

type Query = z.output<typeof searchQuerySchema>;

/**
 * Wandelt die Eingabe in eine sichere FTS5-Abfrage: nur Wörter (Buchstaben/Ziffern),
 * jedes als Präfix in Anführungszeichen, alle müssen vorkommen. Operatoren der
 * FTS5-Syntax aus der Eingabe werden so nie ausgewertet.
 */
export function toFtsQuery(input: string): string | null {
  const words = input.match(/[\p{L}\p{N}]+/gu)?.slice(0, 12) ?? [];
  if (words.length === 0) return null;
  return words.map((w) => `"${w}"*`).join(' ');
}

export function searchEntries(database: DatabaseHandle, userId: number, q: Query): SearchResult {
  const match = toFtsQuery(q.q);
  if (!match) return { total: 0, items: [] };

  const where = ['entries_fts MATCH @match', 'e.user_id = @userId'];
  const params: Record<string, unknown> = { match, userId };
  if (q.categoryId) {
    where.push('f.category_id = @categoryId');
    params.categoryId = q.categoryId;
  }
  if (q.feedId) {
    where.push('e.feed_id = @feedId');
    params.feedId = q.feedId;
  }
  if (q.state === 'later') where.push('e.read_later = 1');
  else if (q.state) {
    where.push('e.state = @state');
    params.state = q.state;
  }
  const from = `FROM entries_fts JOIN entries e ON e.id = entries_fts.rowid JOIN feeds f ON f.id = e.feed_id WHERE ${where.join(' AND ')}`;
  const order =
    q.sort === 'date'
      ? 'coalesce(e.published_at, e.fetched_at) DESC, e.id DESC'
      : 'bm25(entries_fts, 4.0, 1.0), coalesce(e.published_at, e.fetched_at) DESC';

  const total = (
    database.sqlite.prepare(`SELECT count(*) AS n ${from}`).get(params) as { n: number }
  ).n;
  const rows = database.sqlite
    .prepare(
      `SELECT e.id AS id, snippet(entries_fts, 1, @start, @end, '…', 18) AS snippet ${from} ORDER BY ${order} LIMIT @limit OFFSET @offset`,
    )
    .all({
      ...params,
      start: SNIPPET_MARK_START,
      end: SNIPPET_MARK_END,
      limit: q.limit,
      offset: q.offset,
    }) as {
    id: number;
    snippet: string;
  }[];

  const snippets = new Map(rows.map((r) => [r.id, r.snippet]));
  const items: SearchHit[] = loadEntries(
    database.db,
    userId,
    rows.map((r) => r.id),
  ).map((e) => ({
    ...e,
    snippet: snippets.get(e.id) ?? '',
  }));
  return { total, items };
}
