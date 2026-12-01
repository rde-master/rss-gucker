import { z } from 'zod';
import {
  aiInputSchema,
  aiResultSchema,
  apiCategorySchema,
  apiEntrySchema,
  apiFeedSchema,
  entryPageSchema,
  entryQuery,
  errorSchema,
  listEntriesQuery,
  searchQuery,
} from './schemas.js';

type JsonSchema = Record<string, unknown>;

const components: Record<string, JsonSchema> = {};

/** Wandelt ein Zod-Schema in JSON-Schema; benannte Teile landen unter components.schemas. */
function ref(schema: z.ZodType): JsonSchema {
  const json = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    unrepresentable: 'any',
  }) as JsonSchema & {
    $defs?: Record<string, JsonSchema>;
  };
  const rewrite = (value: unknown) =>
    JSON.parse(
      JSON.stringify(value).replaceAll('"#/$defs/', '"#/components/schemas/'),
    ) as JsonSchema;
  for (const [name, def] of Object.entries(json.$defs ?? {})) components[name] = rewrite(def);
  delete json.$schema;
  delete json.$defs;
  return rewrite(json);
}

function queryParams(schema: z.ZodObject): JsonSchema[] {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as {
    properties: Record<string, JsonSchema & { description?: string }>;
    required?: string[];
  };
  return Object.entries(json.properties).map(([name, prop]) => {
    const { description, ...rest } = prop;
    return {
      name,
      in: 'query',
      required: json.required?.includes(name) ?? false,
      description,
      schema: rest,
    };
  });
}

const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } };
const json = (schema: z.ZodType, description: string) => ({
  description,
  content: { 'application/json': { schema: ref(schema) } },
});
const errors = {
  '400': json(errorSchema, 'Ungültige Anfrage'),
  '401': json(errorSchema, 'Token fehlt oder ist ungültig'),
  '404': json(errorSchema, 'Nicht gefunden'),
  '429': json(errorSchema, 'Zu viele Anfragen'),
};

export function buildOpenApi(version: string) {
  const doc = {
    openapi: '3.1.0',
    info: {
      title: 'RSS Gucker API',
      version,
      description:
        'Lesender Zugriff auf Einträge, Feeds und Kategorien des Nutzers sowie Ablage von KI-Ergebnissen. ' +
        'Anmeldung mit dem API-Token (Verwaltung › API & MCP) als `Authorization: Bearer …`. ' +
        'Die API verändert den Lesestatus nicht.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ bearer: [] }],
    paths: {
      '/entries': {
        get: {
          summary: 'Einträge auflisten',
          description:
            'Gefiltert und seitenweise; mit `sinceId` lassen sich neue Einträge nachladen.',
          parameters: queryParams(listEntriesQuery),
          responses: { '200': json(entryPageSchema, 'Seite mit Einträgen'), ...errors },
        },
      },
      '/entries/{id}': {
        get: {
          summary: 'Einzelnen Eintrag abrufen',
          parameters: [idParam, ...queryParams(entryQuery)],
          responses: { '200': json(apiEntrySchema, 'Eintrag mit Markdown und Text'), ...errors },
        },
      },
      '/entries/{id}/ai': {
        put: {
          summary: 'KI-Ergebnis ablegen',
          description: 'Einziger schreibender Endpunkt. Ein vorhandenes Ergebnis wird ersetzt.',
          parameters: [idParam],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: ref(aiInputSchema) } },
          },
          responses: { '200': json(aiResultSchema, 'Gespeichertes Ergebnis'), ...errors },
        },
      },
      '/search': {
        get: {
          summary: 'Volltextsuche',
          parameters: queryParams(searchQuery),
          responses: {
            '200': json(
              z.object({
                total: z.number().int(),
                items: z.array(apiEntrySchema.extend({ snippet: z.string() })),
              }),
              'Treffer',
            ),
            ...errors,
          },
        },
      },
      '/feeds': {
        get: {
          summary: 'Feeds auflisten',
          responses: { '200': json(z.array(apiFeedSchema), 'Feeds'), ...errors },
        },
      },
      '/categories': {
        get: {
          summary: 'Kategorien auflisten',
          responses: { '200': json(z.array(apiCategorySchema), 'Kategorien'), ...errors },
        },
      },
    },
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'API-Token' } },
      schemas: components,
    },
  };
  return doc;
}
