import { and, eq } from 'drizzle-orm';
import type { AiResult } from '@rss-gucker/shared';
import type { aiResultInputSchema } from '@rss-gucker/shared';
import type { z } from 'zod';
import type { Db } from '../db/client.js';
import { aiResults, entries } from '../db/schema.js';
import { notFound } from '../lib/errors.js';

export type AiInput = z.output<typeof aiResultInputSchema>;

export function toAiResult(row: typeof aiResults.$inferSelect): AiResult {
  return {
    summary: row.summary,
    tags: row.tags,
    relevance: row.relevance,
    model: row.model,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function getAiResult(db: Db, userId: number, entryId: number): AiResult | null {
  const row = db
    .select()
    .from(aiResults)
    .where(and(eq(aiResults.entryId, entryId), eq(aiResults.userId, userId)))
    .get();
  return row ? toAiResult(row) : null;
}

/** Legt das KI-Ergebnis zu einem eigenen Eintrag ab (ersetzt ein vorhandenes). */
export function saveAiResult(
  db: Db,
  userId: number,
  entryId: number,
  input: AiInput,
  now = new Date(),
): AiResult {
  const entry = db
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.id, entryId), eq(entries.userId, userId)))
    .get();
  if (!entry) throw notFound('Eintrag');
  const tags = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))];
  const values = {
    summary: input.summary,
    tags,
    relevance: input.relevance,
    model: input.model,
    updatedAt: now,
  };
  const row = db
    .insert(aiResults)
    .values({ entryId, userId, ...values })
    .onConflictDoUpdate({ target: aiResults.entryId, set: values })
    .returning()
    .get();
  return toAiResult(row);
}
