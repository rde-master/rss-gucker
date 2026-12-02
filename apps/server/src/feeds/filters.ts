import { and, eq } from 'drizzle-orm';
import type { FeedFilterRule } from '@rss-gucker/shared';
import type { Db } from '../db/client.js';
import { entries } from '../db/schema.js';

const normalize = (s: string) => s.normalize('NFC').toLocaleLowerCase('de').trim();

/** Prüft, ob ein Eintrag (Titel, Anriss) eine der Filterregeln erfüllt. */
export function matchesFilters(
  rules: readonly FeedFilterRule[],
  entry: { title: string; summaryText: string | null },
): boolean {
  if (rules.length === 0) return false;
  const title = normalize(entry.title);
  const summary = normalize(entry.summaryText ?? '');
  return rules.some((rule) => {
    const value = normalize(rule.value);
    if (!value) return false;
    const fields = rule.field === 'title' ? [title] : [title, summary];
    return fields.some((f) => (rule.match === 'prefix' ? f.startsWith(value) : f.includes(value)));
  });
}

/**
 * Bewertet alle Einträge eines Feeds neu (nach Änderung der Regeln). Einträge, die keine
 * Regel mehr erfüllen, erscheinen wieder. Liefert die Anzahl geänderter Einträge.
 */
export function applyFilters(
  db: Db,
  userId: number,
  feedId: number,
  rules: readonly FeedFilterRule[],
): number {
  return db.transaction((tx) => {
    const rows = tx
      .select({
        id: entries.id,
        title: entries.title,
        summaryText: entries.summaryText,
        filtered: entries.filtered,
      })
      .from(entries)
      .where(and(eq(entries.userId, userId), eq(entries.feedId, feedId)))
      .all();
    let changed = 0;
    for (const row of rows) {
      const filtered = matchesFilters(rules, row);
      if (filtered === row.filtered) continue;
      tx.update(entries).set({ filtered }).where(eq(entries.id, row.id)).run();
      changed++;
    }
    return changed;
  });
}
