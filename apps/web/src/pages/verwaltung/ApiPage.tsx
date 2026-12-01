import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CodeBlock, CopyButton } from '../../components/CopyButton';
import { useConfirm } from '../../components/ConfirmDialog';
import { Badge, Button, Card, ErrorText, PageHeader, Spinner } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDateTime, formatRelative } from '../../lib/format';
import { useTokenMutations, useTokens } from '../../lib/queries';

interface OpenApiParam {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: { type?: string; enum?: string[]; default?: unknown };
}
interface OpenApiOperation {
  summary?: string;
  description?: string;
  parameters?: OpenApiParam[];
  requestBody?: { content?: { 'application/json'?: { schema?: { $ref?: string } } } };
}
interface OpenApiSchema {
  properties?: Record<string, { type?: string; description?: string }>;
  required?: string[];
}
interface OpenApiDoc {
  info: { version: string; description?: string };
  paths: Record<string, Record<string, OpenApiOperation>>;
  components?: { schemas?: Record<string, OpenApiSchema> };
}

/** Felder des JSON-Bodys aus dem referenzierten Schema (Pflichtfelder mit *). */
function bodyFields(doc: OpenApiDoc, op: OpenApiOperation): string | null {
  const ref = op.requestBody?.content?.['application/json']?.schema?.$ref;
  const schema = ref ? doc.components?.schemas?.[ref.split('/').pop()!] : undefined;
  if (!schema?.properties) return null;
  return Object.keys(schema.properties)
    .map((name) => (schema.required?.includes(name) ? `${name}*` : name))
    .join(', ');
}

const methodTone = { get: 'blue', put: 'amber', post: 'green', delete: 'red' } as const;

function typeOf(p: OpenApiParam): string {
  if (p.schema?.enum) return p.schema.enum.join(' | ');
  return p.schema?.type ?? '';
}

function ApiReference() {
  const doc = useQuery({
    queryKey: ['openapi'],
    queryFn: async () => (await fetch('/api/v1/openapi.json')).json() as Promise<OpenApiDoc>,
    staleTime: Infinity,
  });
  if (doc.isPending) return <Spinner />;
  if (doc.isError || !doc.data) return <ErrorText>Dokumentation nicht verfügbar.</ErrorText>;
  return (
    <div className="space-y-4">
      {Object.entries(doc.data.paths).flatMap(([path, methods]) =>
        Object.entries(methods).map(([method, op]) => (
          <Card key={`${method} ${path}`} className="min-w-0 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={methodTone[method as keyof typeof methodTone] ?? 'neutral'}>
                {method.toUpperCase()}
              </Badge>
              <code className="font-mono text-sm font-semibold break-all">/api/v1{path}</code>
              <span className="text-sm text-stone-600 dark:text-stone-400">{op.summary}</span>
            </div>
            {op.description && (
              <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">{op.description}</p>
            )}
            {bodyFields(doc.data, op) && (
              <p className="mt-2 text-sm">
                <span className="text-stone-500">JSON-Body: </span>
                <code className="font-mono text-xs">{bodyFields(doc.data, op)}</code>
              </p>
            )}
            {op.parameters && op.parameters.length > 0 && (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-stone-500">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Parameter</th>
                      <th className="py-1 pr-3 font-medium">Typ</th>
                      <th className="py-1 font-medium">Beschreibung</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
                    {op.parameters.map((p) => (
                      <tr key={p.name}>
                        <td className="py-1 pr-3 font-mono whitespace-nowrap">
                          {p.name}
                          {p.required && <span className="text-red-600">*</span>}
                        </td>
                        <td className="py-1 pr-3 font-mono text-stone-500">{typeOf(p)}</td>
                        <td className="py-1 text-stone-600 dark:text-stone-400">{p.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )),
      )}
    </div>
  );
}

export function ApiPage() {
  const tokens = useTokens();
  const { create, revoke } = useTokenMutations();
  const [confirmElement, confirm] = useConfirm();
  const [fresh, setFresh] = useState<string | null>(null);
  const origin = window.location.origin;
  const info = tokens.data?.api;
  const shownToken = fresh ?? '<API-TOKEN>';

  const generate = async () => {
    if (info) {
      const ok = await confirm({
        title: 'Neues Token erzeugen?',
        message:
          'Das bisherige Token wird sofort ungültig. Angebundene Programme brauchen danach das neue Token.',
        confirmLabel: 'Neues Token erzeugen',
        danger: true,
      });
      if (!ok) return;
    }
    create.mutate('api', { onSuccess: (created) => setFresh(created.token) });
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'Token löschen?',
      message:
        'API und MCP-Server sind danach nicht mehr erreichbar, bis ein neues Token erzeugt wird.',
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (ok) revoke.mutate('api', { onSuccess: () => setFresh(null) });
  };

  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        'rss-gucker': {
          type: 'http',
          url: `${origin}/mcp`,
          headers: { Authorization: `Bearer ${shownToken}` },
        },
      },
    },
    null,
    2,
  );
  const curl = `curl -H "Authorization: Bearer ${shownToken}" \\\n  "${origin}/api/v1/entries?state=unread&limit=5"`;
  const claudeCode = `claude mcp add --transport http rss-gucker ${origin}/mcp \\\n  --header "Authorization: Bearer ${shownToken}"`;

  return (
    <section className="space-y-8">
      <PageHeader
        title="API & MCP"
        description="Zugriff für KI-Werkzeuge und eigene Skripte: lesen und KI-Ergebnisse ablegen, sonst nichts."
      />

      <Card className="min-w-0 space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">API-Token</h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Gilt für die REST-API und den MCP-Server. Es gibt genau ein Token pro Nutzer.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => void generate()} busy={create.isPending}>
              {info ? 'Neues Token erzeugen' : 'Token erzeugen'}
            </Button>
            {info && (
              <Button variant="ghost" onClick={() => void remove()}>
                Löschen
              </Button>
            )}
          </div>
        </div>
        {tokens.isPending && <Spinner />}
        {info && (
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Aktiv: <code className="font-mono">{info.prefix}…</code> · erzeugt{' '}
            {formatDateTime(info.createdAt)} · zuletzt benutzt{' '}
            {info.lastUsedAt ? formatRelative(info.lastUsedAt) : 'noch nie'}
          </p>
        )}
        {tokens.isSuccess && !info && (
          <p className="text-sm text-stone-500">Noch kein Token vorhanden.</p>
        )}
        {fresh && (
          <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
            <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
              Das Token wird nur jetzt angezeigt. Bitte sicher aufbewahren.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code
                className="min-w-0 flex-1 rounded bg-white px-2 py-1 font-mono text-xs break-all dark:bg-stone-900"
                data-testid="neues-token"
              >
                {fresh}
              </code>
              <CopyButton text={fresh} />
            </div>
          </div>
        )}
        <ErrorText>
          {(create.isError && errorMessage(create.error)) ||
            (revoke.isError && errorMessage(revoke.error))}
        </ErrorText>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0 space-y-3 p-5">
          <h2 className="font-semibold">MCP-Server</h2>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Adresse <code className="font-mono">{origin}/mcp</code> (Streamable HTTP). Werkzeuge:
            list_entries, get_entry, search_entries, list_feeds, list_categories, save_ai_result.
          </p>
          <p className="text-sm font-medium">Claude Code</p>
          <CodeBlock code={claudeCode} />
          <p className="text-sm font-medium">Konfigurationsdatei (z. B. Claude Desktop)</p>
          <CodeBlock code={mcpConfig} />
        </Card>
        <Card className="min-w-0 space-y-3 p-5">
          <h2 className="font-semibold">REST-API</h2>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Basisadresse <code className="font-mono">{origin}/api/v1</code>. Antworten als JSON mit
            Text als Markdown und reinem Text; das bereinigte HTML mit{' '}
            <code className="font-mono">html=true</code>. Die API verändert den Lesestatus nicht.
          </p>
          <CodeBlock code={curl} />
          <p className="text-sm">
            <a
              href="/api/v1/openapi.json"
              target="_blank"
              rel="noopener"
              className="font-medium text-brand-700 underline dark:text-brand-500"
            >
              OpenAPI-Dokument (JSON)
            </a>
          </p>
        </Card>
      </div>

      <div>
        <h2 className="mb-3 text-lg font-semibold">Endpunkte</h2>
        <ApiReference />
      </div>
      {confirmElement}
    </section>
  );
}
