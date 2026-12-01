import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiResultInputSchema } from '@rss-gucker/shared';
import { z } from 'zod';
import { saveAiResult } from '../ai/service.js';
import type { AppContext } from '../context.js';
import { recordEvent } from '../events/record.js';
import { AppError } from '../lib/errors.js';
import {
  getApiEntry,
  listApiCategories,
  listApiEntries,
  listApiFeeds,
  searchApiEntries,
} from '../v1/service.js';

const INSTRUCTIONS = `RSS Gucker ist ein RSS-Reader. Über diese Werkzeuge liest du die Einträge, Feeds und Kategorien des Nutzers und legst KI-Ergebnisse (Zusammenfassung, Schlagwörter, Relevanz 0–100) zu Einträgen ab.
Typischer Ablauf: list_entries (z. B. state=unread) → get_entry für den Text als Markdown → save_ai_result.
Der Lesestatus wird dabei nicht verändert. Andere Schreibzugriffe gibt es nicht.`;

function result(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function failure(error: unknown) {
  const message =
    error instanceof AppError || error instanceof Error ? error.message : 'Unbekannter Fehler';
  return { isError: true, content: [{ type: 'text' as const, text: message }] };
}

const readOnly = { readOnlyHint: true, openWorldHint: false } as const;

/** Erzeugt einen MCP-Server für einen Nutzer (zustandslos, je Anfrage). */
export function createMcpServer(ctx: AppContext, userId: number): McpServer {
  const server = new McpServer(
    { name: 'rss-gucker', version: ctx.config.version },
    { instructions: INSTRUCTIONS },
  );
  const run = async <T>(tool: string, fn: () => T) => {
    recordEvent(ctx.db, { userId, type: 'mcp.call', meta: { tool } });
    try {
      return result(await fn());
    } catch (error) {
      return failure(error);
    }
  };

  server.registerTool(
    'list_entries',
    {
      title: 'Einträge auflisten',
      description:
        'Listet Einträge, neueste zuerst. Filter nach Zustand, Kategorie, Feed, Zeitpunkt oder „seit ID“. Ohne includeContent nur Metadaten (Text per get_entry).',
      inputSchema: {
        state: z.enum(['unread', 'seen', 'read']).optional().describe('Lesestatus'),
        categoryId: z.number().int().positive().optional(),
        feedId: z.number().int().positive().optional(),
        readLater: z.boolean().optional().describe('Nur „Später lesen“'),
        since: z
          .string()
          .optional()
          .describe('Nur nach diesem Zeitpunkt (ISO 8601) abgerufene Einträge'),
        sinceId: z.number().int().nonnegative().optional().describe('Nur Einträge mit größerer ID'),
        limit: z.number().int().min(1).max(50).default(20),
        cursor: z.string().max(100).optional().describe('nextCursor der vorigen Antwort'),
        includeContent: z.boolean().default(false).describe('Markdown und Text mitliefern'),
      },
      annotations: readOnly,
    },
    (args) =>
      run('list_entries', () =>
        listApiEntries(ctx.db, userId, {
          state: args.state,
          categoryId: args.categoryId,
          feedId: args.feedId,
          readLater: args.readLater,
          since: args.since ? new Date(args.since).toISOString() : undefined,
          sinceId: args.sinceId,
          from: undefined,
          to: undefined,
          sort: 'published',
          limit: args.limit,
          cursor: args.cursor,
          content: args.includeContent,
          html: false,
        }),
      ),
  );

  server.registerTool(
    'get_entry',
    {
      title: 'Eintrag abrufen',
      description:
        'Liefert einen Eintrag mit Metadaten, Text als Markdown und reinem Text sowie einem vorhandenen KI-Ergebnis.',
      inputSchema: { id: z.number().int().positive().describe('ID des Eintrags') },
      annotations: readOnly,
    },
    ({ id }) =>
      run('get_entry', () => getApiEntry(ctx.db, userId, id, { content: true, html: false })),
  );

  server.registerTool(
    'search_entries',
    {
      title: 'Einträge durchsuchen',
      description:
        'Volltextsuche über Titel und Text. Alle Wörter müssen vorkommen, Wortanfänge genügen.',
      inputSchema: {
        query: z.string().min(1).max(200),
        state: z.enum(['unread', 'seen', 'read', 'later']).optional(),
        categoryId: z.number().int().positive().optional(),
        feedId: z.number().int().positive().optional(),
        sort: z.enum(['relevance', 'date']).default('relevance'),
        limit: z.number().int().min(1).max(50).default(10),
      },
      annotations: readOnly,
    },
    (args) =>
      run('search_entries', () =>
        searchApiEntries(ctx.database, userId, {
          q: args.query,
          state: args.state,
          categoryId: args.categoryId,
          feedId: args.feedId,
          sort: args.sort,
          limit: args.limit,
          offset: 0,
          content: false,
        }),
      ),
  );

  server.registerTool(
    'list_feeds',
    {
      title: 'Feeds auflisten',
      description: 'Alle Feeds mit Kategorie, Status und Anzahl ungelesener Einträge.',
      annotations: readOnly,
    },
    () => run('list_feeds', () => listApiFeeds(ctx.db, userId)),
  );

  server.registerTool(
    'list_categories',
    {
      title: 'Kategorien auflisten',
      description: 'Alle Kategorien mit Anzahl Feeds und ungelesener Einträge.',
      annotations: readOnly,
    },
    () => run('list_categories', () => listApiCategories(ctx.db, userId)),
  );

  server.registerTool(
    'save_ai_result',
    {
      title: 'KI-Ergebnis ablegen',
      description:
        'Speichert Zusammenfassung, Schlagwörter und Relevanz (0–100) zu einem Eintrag; ersetzt ein vorhandenes Ergebnis.',
      inputSchema: { entryId: z.number().int().positive(), ...aiResultInputSchema.shape },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ entryId, ...input }) =>
      run('save_ai_result', () => {
        const saved = saveAiResult(ctx.db, userId, entryId, aiResultInputSchema.parse(input));
        recordEvent(ctx.db, {
          userId,
          type: 'ai.saved',
          entryId,
          meta: { via: 'mcp', model: saved.model },
        });
        ctx.notifier.collectAi(userId, entryId, saved.relevance);
        return saved;
      }),
  );

  return server;
}
