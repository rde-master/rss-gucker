import type { EventType } from '@rss-gucker/shared';
import type { Db } from '../db/client.js';
import { events } from '../db/schema.js';

export interface EventInput {
  userId?: number | null;
  type: EventType;
  feedId?: number | null;
  entryId?: number | null;
  value?: number | null;
  meta?: Record<string, unknown>;
}

/** Erfasst ein Rohereignis für die Statistik. Fehler hier dürfen nie den Vorgang stören. */
export function recordEvent(db: Db, input: EventInput): void {
  try {
    db.insert(events)
      .values({
        userId: input.userId ?? null,
        type: input.type,
        feedId: input.feedId ?? null,
        entryId: input.entryId ?? null,
        value: input.value ?? null,
        meta: input.meta ?? null,
      })
      .run();
  } catch {
    /* Statistik ist nachrangig */
  }
}
