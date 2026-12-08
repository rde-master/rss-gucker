import { and, asc, count, eq } from 'drizzle-orm';
import type { Widget, WidgetCount } from '@rss-gucker/shared';
import type { widgetInputSchema } from '@rss-gucker/shared';
import type { z } from 'zod';
import { notHiddenDuplicate } from '../entries/duplicates.js';
import type { Db } from '../db/client.js';
import { categories, entries, feeds, widgets } from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';

type Input = z.output<typeof widgetInputSchema>;
type Row = typeof widgets.$inferSelect;

function filterName(db: Db, row: Pick<Row, 'userId' | 'filterType' | 'filterId'>): string {
  if (row.filterType === 'category' && row.filterId) {
    return (
      db
        .select({ name: categories.name })
        .from(categories)
        .where(and(eq(categories.id, row.filterId), eq(categories.userId, row.userId)))
        .get()?.name ?? 'Gelöschte Kategorie'
    );
  }
  if (row.filterType === 'feed' && row.filterId) {
    const f = db
      .select({ title: feeds.title, custom: feeds.customTitle })
      .from(feeds)
      .where(and(eq(feeds.id, row.filterId), eq(feeds.userId, row.userId)))
      .get();
    return f ? (f.custom ?? f.title) : 'Gelöschter Feed';
  }
  return 'Alle Feeds';
}

function toDto(db: Db, row: Row): Widget {
  return {
    id: row.id,
    name: row.name,
    filterType: row.filterType,
    filterId: row.filterId,
    filterName: filterName(db, row),
    label: row.label,
    size: row.size,
    backgroundColor: row.backgroundColor,
    textColor: row.textColor,
    accentColor: row.accentColor,
    createdAt: row.createdAt.toISOString(),
  };
}

function assertFilter(db: Db, userId: number, input: Input): void {
  if (input.filterType === 'category') {
    const ok = db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, input.filterId!), eq(categories.userId, userId)))
      .get();
    if (!ok) throw badRequest('Diese Kategorie gibt es nicht');
  }
  if (input.filterType === 'feed') {
    const ok = db
      .select({ id: feeds.id })
      .from(feeds)
      .where(and(eq(feeds.id, input.filterId!), eq(feeds.userId, userId)))
      .get();
    if (!ok) throw badRequest('Diesen Feed gibt es nicht');
  }
}

export function listWidgets(db: Db, userId: number): Widget[] {
  return db
    .select()
    .from(widgets)
    .where(eq(widgets.userId, userId))
    .orderBy(asc(widgets.id))
    .all()
    .map((r) => toDto(db, r));
}

function getRow(db: Db, userId: number, id: number): Row {
  const row = db
    .select()
    .from(widgets)
    .where(and(eq(widgets.id, id), eq(widgets.userId, userId)))
    .get();
  if (!row) throw notFound('Widget');
  return row;
}

export function createWidget(db: Db, userId: number, input: Input): Widget {
  assertFilter(db, userId, input);
  const row = db
    .insert(widgets)
    .values({ userId, ...input })
    .returning()
    .get();
  return toDto(db, row);
}

export function updateWidget(db: Db, userId: number, id: number, input: Input): Widget {
  getRow(db, userId, id);
  assertFilter(db, userId, input);
  const row = db
    .update(widgets)
    .set(input)
    .where(and(eq(widgets.id, id), eq(widgets.userId, userId)))
    .returning()
    .get()!;
  return toDto(db, row);
}

export function deleteWidget(db: Db, userId: number, id: number): void {
  getRow(db, userId, id);
  db.delete(widgets)
    .where(and(eq(widgets.id, id), eq(widgets.userId, userId)))
    .run();
}

/** Anzahl ungelesener Einträge für den Filter eines Widgets. */
export function widgetCount(db: Db, userId: number, id: number, now = new Date()): WidgetCount {
  const row = getRow(db, userId, id);
  const conditions = [
    eq(entries.userId, userId),
    eq(entries.state, 'unread'),
    eq(entries.filtered, false),
  ];
  if (row.filterType === 'feed' && row.filterId) conditions.push(eq(entries.feedId, row.filterId));
  // Doppelte Beiträge zählen einmal (wie in der Übersicht); im Feed-Widget zählt jeder Eintrag.
  else conditions.push(notHiddenDuplicate);
  if (row.filterType === 'category' && row.filterId)
    conditions.push(eq(feeds.categoryId, row.filterId));
  const n = db
    .select({ n: count() })
    .from(entries)
    .innerJoin(feeds, eq(feeds.id, entries.feedId))
    .where(and(...conditions))
    .get()!.n;
  return {
    count: n,
    label: row.label,
    filterName: filterName(db, row),
    updatedAt: now.toISOString(),
  };
}
