import { and, eq, inArray, ne, notInArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { entries } from '../db/schema.js';

/**
 * Doppelter Beitrag, der nicht angezeigt wird: Ein anderer Feed desselben Nutzers hat einen
 * Eintrag mit genau gleichem Titel, der nicht gefiltert ist und früher gespeichert wurde.
 * Angezeigt wird nur dieser erste Eintrag. Voll qualifiziert geschrieben (Drizzle-Falle bei
 * korrelierten Unterabfragen).
 */
export const isHiddenDuplicate: SQL = sql`exists (select 1 from "entries" "d" where "d"."user_id" = "entries"."user_id" and "d"."title" = "entries"."title" and "d"."feed_id" <> "entries"."feed_id" and "d"."filtered" = 0 and "d"."id" < "entries"."id")`;

export const notHiddenDuplicate: SQL = sql`not ${isHiddenDuplicate}`;

/**
 * Einträge, deren Titel auch in einem anderen Feed vorkommt, zusammen mit allen Einträgen
 * dieses Titels (außer den übergebenen). Wiederholungen nur im selben Feed zählen nicht.
 */
export function duplicateSiblings(db: Db, userId: number, ids: readonly number[]): number[] {
  if (ids.length === 0) return [];
  const titles = db
    .selectDistinct({ title: entries.title })
    .from(entries)
    .where(and(eq(entries.userId, userId), inArray(entries.id, [...ids])))
    .all()
    .map((r) => r.title);
  if (titles.length === 0) return [];
  const rows = db
    .select({ id: entries.id, feedId: entries.feedId, title: entries.title })
    .from(entries)
    .where(and(eq(entries.userId, userId), inArray(entries.title, titles)))
    .all();
  const byTitle = new Map<string, typeof rows>();
  for (const row of rows) byTitle.set(row.title, [...(byTitle.get(row.title) ?? []), row]);
  const own = new Set(ids);
  const siblings: number[] = [];
  for (const group of byTitle.values()) {
    if (new Set(group.map((r) => r.feedId)).size < 2) continue;
    for (const r of group) if (!own.has(r.id)) siblings.push(r.id);
  }
  return siblings;
}

type StateChange =
  | { state: 'seen'; seenAt: Date }
  | { state: 'read'; readAt: Date }
  | { state: 'unread'; seenAt: null; readAt: null };

/**
 * Lesestatus auf die Duplikate übertragen (gesehen/gelesen/ungelesen wirken auf alle Kopien).
 * „Gesehen“ stuft nur ungelesene hoch, „gelesen“ nie zurück.
 */
export function syncDuplicateState(
  db: Db,
  userId: number,
  ids: readonly number[],
  change: StateChange,
): void {
  const siblings = duplicateSiblings(db, userId, ids);
  if (siblings.length === 0) return;
  const stateCondition =
    change.state === 'seen' ? eq(entries.state, 'unread') : ne(entries.state, change.state);
  db.update(entries)
    .set(change)
    .where(
      and(
        eq(entries.userId, userId),
        inArray(entries.id, siblings),
        notInArray(entries.id, [...ids]),
        stateCondition,
      ),
    )
    .run();
}

/** Status für einen neuen Eintrag: den des bereits vorhandenen Beitrags in einem anderen Feed. */
export function inheritedState(
  db: Db,
  userId: number,
  feedId: number,
  title: string,
): Pick<typeof entries.$inferInsert, 'state' | 'seenAt' | 'readAt'> {
  const existing = db
    .select({ state: entries.state, seenAt: entries.seenAt, readAt: entries.readAt })
    .from(entries)
    .where(
      and(
        eq(entries.userId, userId),
        eq(entries.title, title),
        ne(entries.feedId, feedId),
        eq(entries.filtered, false),
      ),
    )
    .orderBy(entries.id)
    .limit(1)
    .get();
  if (!existing || existing.state === 'unread') return {};
  return existing;
}
