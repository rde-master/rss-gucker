import { aiResultInputSchema } from '@rss-gucker/shared';
import { z } from 'zod';

// Abfrage- und Antwortschemas der öffentlichen API. Sie dienen zugleich als Quelle
// für das OpenAPI-Dokument (z.toJSONSchema).

const isoDate = z.iso.datetime({ offset: true }).meta({ description: 'Zeitpunkt nach ISO 8601' });
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

export const entryStateSchema = z.enum(['unread', 'seen', 'read']).meta({
  description: 'Lesestatus: ungelesen, gesehen (durchgescrollt) oder gelesen (geöffnet)',
});

export const listEntriesQuery = z.object({
  state: entryStateSchema.optional(),
  categoryId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .meta({ description: 'Nur diese Kategorie' }),
  feedId: z.coerce.number().int().positive().optional().meta({ description: 'Nur dieser Feed' }),
  readLater: bool.optional().meta({ description: 'Nur „Später lesen“ (true) bzw. ohne (false)' }),
  from: isoDate.optional().meta({ description: 'Veröffentlicht ab (ersatzweise Abrufzeit)' }),
  to: isoDate.optional().meta({ description: 'Veröffentlicht bis (ersatzweise Abrufzeit)' }),
  sinceId: z.coerce
    .number()
    .int()
    .nonnegative()
    .optional()
    .meta({ description: 'Nur Einträge mit größerer ID (zum Nachladen neuer Einträge)' }),
  since: isoDate
    .optional()
    .meta({ description: 'Nur Einträge, die nach diesem Zeitpunkt abgerufen wurden' }),
  sort: z.enum(['published', 'id']).default('published').meta({
    description:
      'published: neueste zuerst (Veröffentlichung, ersatzweise Abruf); id: aufsteigend nach ID – zum lückenlosen Nachladen mit sinceId',
  }),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z
    .string()
    .max(100)
    .optional()
    .meta({ description: 'Wert von nextCursor der vorigen Seite' }),
  content: bool.default(true).meta({ description: 'Text als Markdown und reinen Text mitliefern' }),
  html: bool.default(false).meta({ description: 'Zusätzlich das bereinigte HTML mitliefern' }),
});

export const entryQuery = z.object({
  html: bool.default(false).meta({ description: 'Zusätzlich das bereinigte HTML mitliefern' }),
});

export const searchQuery = z.object({
  q: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .meta({ description: 'Suchbegriffe (alle müssen vorkommen, Wortanfänge genügen)' }),
  state: z.enum(['unread', 'seen', 'read', 'later']).optional(),
  categoryId: z.coerce.number().int().positive().optional(),
  feedId: z.coerce.number().int().positive().optional(),
  sort: z.enum(['relevance', 'date']).default('relevance'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
  content: bool
    .default(false)
    .meta({ description: 'Text als Markdown und reinen Text mitliefern' }),
});

export const aiResultSchema = z
  .object({
    summary: z.string(),
    tags: z.array(z.string()),
    relevance: z.number().int().min(0).max(100),
    model: z.string(),
    updatedAt: z.string(),
  })
  .meta({ id: 'AiResult', description: 'KI-Ergebnis zu einem Eintrag' });

export const aiInputSchema = aiResultInputSchema.meta({
  id: 'AiResultInput',
  description: 'Zusammenfassung, Schlagwörter (max. 20), Relevanz 0–100 und Modellname',
});

export const apiEntrySchema = z
  .object({
    id: z.number().int(),
    title: z.string(),
    link: z.string().nullable(),
    author: z.string().nullable(),
    publishedAt: z.string().nullable(),
    fetchedAt: z.string(),
    state: entryStateSchema,
    readLater: z.boolean(),
    filtered: z.boolean().meta({
      description:
        'Durch eine Filterregel des Feeds ausgeblendet. Listen liefern solche Einträge nur mit readLater=true; die Suche findet sie.',
    }),
    feed: z.object({ id: z.number().int(), title: z.string(), url: z.string() }),
    category: z.object({ id: z.number().int(), name: z.string() }),
    imageSourceUrl: z
      .string()
      .nullable()
      .meta({ description: 'Ursprüngliche Bildadresse aus Feed bzw. Seite' }),
    fulltext: z.enum(['pending', 'done', 'fallback', 'none']).meta({
      description:
        'done: Volltext der Website; fallback: nur Anriss aus dem Feed; pending: noch nicht verarbeitet; none: kein Link',
    }),
    content: z
      .object({
        markdown: z.string().nullable(),
        text: z.string().nullable(),
        html: z.string().nullable().optional(),
      })
      .optional(),
    ai: aiResultSchema.nullable(),
  })
  .meta({ id: 'Entry', description: 'Eintrag mit Metadaten, Text und KI-Ergebnis' });

export const entryPageSchema = z
  .object({ items: z.array(apiEntrySchema), nextCursor: z.string().nullable() })
  .meta({ id: 'EntryPage' });

export const searchResultSchema = z
  .object({
    total: z.number().int(),
    items: z.array(
      apiEntrySchema.extend({
        snippet: z.string().meta({ description: 'Textausschnitt, Treffer **fett**' }),
      }),
    ),
  })
  .meta({ id: 'SearchResult' });

export const apiFeedSchema = z
  .object({
    id: z.number().int(),
    title: z.string(),
    url: z.string(),
    siteUrl: z.string().nullable(),
    category: z.object({ id: z.number().int(), name: z.string() }),
    paused: z.boolean(),
    lastSuccessAt: z.string().nullable(),
    errorCount: z.number().int(),
    lastError: z.string().nullable(),
    entryCount: z.number().int(),
    unreadCount: z.number().int(),
  })
  .meta({ id: 'Feed' });

export const apiCategorySchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    color: z.string(),
    feedCount: z.number().int(),
    unreadCount: z.number().int(),
  })
  .meta({ id: 'Category' });

export const errorSchema = z
  .object({ error: z.string(), code: z.string().optional() })
  .meta({ id: 'Error', description: 'Fehlermeldung (Deutsch) und Code' });

export type ApiEntry = z.infer<typeof apiEntrySchema>;
export type ApiFeed = z.infer<typeof apiFeedSchema>;
export type ApiCategory = z.infer<typeof apiCategorySchema>;
