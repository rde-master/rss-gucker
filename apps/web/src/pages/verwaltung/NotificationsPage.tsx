import { useState, type FormEvent } from 'react';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ErrorText,
  Field,
  Input,
  PageHeader,
  SuccessText,
  LoadError,
  Spinner,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import {
  useNotificationLog,
  useNotificationMutations,
  useNotificationSettings,
} from '../../lib/queries';

const reasonLabels: Record<string, string> = {
  feed: 'Feed',
  keyword: 'Stichwort',
  ai: 'KI-Relevanz',
  test: 'Test',
};

export function NotificationsPage() {
  const settings = useNotificationSettings();
  const log = useNotificationLog();
  const { update, test } = useNotificationMutations();
  const [userKey, setUserKey] = useState<string | null>(null);
  const [appToken, setAppToken] = useState('');
  const [keywords, setKeywords] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  // Sofortige Rückmeldung für den Schalter (die Speicherung läuft im Hintergrund).
  const [aiEnabled, setAiEnabled] = useState<boolean | null>(null);
  const s = settings.data;
  if (settings.isError)
    return (
      <LoadError message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />
    );
  if (!s) return <Spinner />;

  const saveCredentials = (e: FormEvent) => {
    e.preventDefault();
    setSaved(null);
    update.mutate(
      {
        pushoverUserKey: (userKey ?? s.pushoverUserKey ?? '').trim() || null,
        ...(appToken.trim() ? { pushoverAppToken: appToken.trim() } : {}),
      },
      {
        onSuccess: () => {
          test.reset();
          setAppToken('');
          setUserKey(null);
          setSaved('Zugangsdaten gespeichert.');
        },
      },
    );
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title="Benachrichtigungen"
        description="Treffer per Pushover aufs Handy – mehrere Treffer eines Abrufs kommen gebündelt in einer Nachricht."
      />

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Pushover</h2>
          {s.configured ? (
            <Badge tone="green">Eingerichtet</Badge>
          ) : (
            <Badge>Nicht eingerichtet</Badge>
          )}
        </div>
        <p className="text-sm text-stone-600 dark:text-stone-400">
          Nutzerschlüssel aus der Pushover-App bzw. pushover.net; App-Token einer eigenen Anwendung,
          die du dort anlegst. Das App-Token wird nach dem Speichern nicht mehr angezeigt.
        </p>
        <form onSubmit={saveCredentials} className="grid gap-4 sm:grid-cols-2">
          <Field label="Nutzerschlüssel">
            {(id) => (
              <Input
                id={id}
                value={userKey ?? s.pushoverUserKey ?? ''}
                onChange={(e) => setUserKey(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            )}
          </Field>
          <Field
            label="App-Token"
            hint={s.pushoverAppTokenSet ? 'Gespeichert – nur zum Ändern neu eingeben.' : undefined}
          >
            {(id) => (
              <Input
                id={id}
                type="password"
                value={appToken}
                onChange={(e) => setAppToken(e.target.value)}
                placeholder={s.pushoverAppTokenSet ? '••••••••••••••••' : ''}
                autoComplete="off"
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={update.isPending}>
              Speichern
            </Button>
            <Button
              onClick={() => {
                setSaved(null);
                test.mutate();
              }}
              busy={test.isPending}
              disabled={!s.configured}
            >
              Testnachricht senden
            </Button>
          </div>
        </form>
        <SuccessText>{saved ?? (test.data?.ok && 'Testnachricht gesendet.')}</SuccessText>
        <ErrorText>
          {(update.isError && errorMessage(update.error)) ||
            (test.data && !test.data.ok && test.data.error) ||
            (test.isError && errorMessage(test.error))}
        </ErrorText>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Auslöser</h2>
        <p className="text-sm text-stone-600 dark:text-stone-400">
          Feeds mit dem Schalter „Benachrichtigen“ melden jeden neuen Eintrag (einstellbar unter
          Feeds › Bearbeiten). Dazu kommen:
        </p>
        <Field
          label="Stichwörter (eines je Zeile)"
          hint="Gilt für alle Feeds; gesucht wird in Titel und Anriss, Groß- und Kleinschreibung egal."
        >
          {(id) => (
            <textarea
              id={id}
              rows={4}
              value={keywords ?? s.keywords}
              onChange={(e) => setKeywords(e.target.value)}
              onBlur={() =>
                keywords !== null &&
                keywords !== s.keywords &&
                update.mutate({ keywords }, { onSuccess: () => setKeywords(null) })
              }
              className="block w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-stone-700 dark:bg-stone-900"
            />
          )}
        </Field>
        <Checkbox
          label="Bei hoher KI-Relevanz benachrichtigen"
          hint="Wenn eine KI über API oder MCP eine Relevanz ab dem Schwellwert ablegt."
          checked={aiEnabled ?? s.aiEnabled}
          onChange={(e) => {
            const value = e.target.checked;
            setAiEnabled(value);
            update.mutate({ aiEnabled: value }, { onSettled: () => setAiEnabled(null) });
          }}
        />
        {(aiEnabled ?? s.aiEnabled) && (
          <div className="flex items-center gap-3">
            <label htmlFor="ki-schwelle" className="text-sm">
              Schwellwert
            </label>
            <input
              id="ki-schwelle"
              type="range"
              min={0}
              max={100}
              step={5}
              defaultValue={s.aiThreshold}
              onPointerUp={(e) =>
                update.mutate({ aiThreshold: Number((e.target as HTMLInputElement).value) })
              }
              onKeyUp={(e) =>
                update.mutate({ aiThreshold: Number((e.target as HTMLInputElement).value) })
              }
              className="flex-1 accent-brand-600"
            />
            <span className="w-8 text-right text-sm font-semibold tabular-nums">
              {s.aiThreshold}
            </span>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-semibold">Zuletzt gesendet</h2>
        {log.data && log.data.length === 0 && (
          <p className="text-sm text-stone-500">Noch keine Nachrichten.</p>
        )}
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {log.data?.map((n) => (
            <li key={n.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="text-stone-500 tabular-nums">{formatDateTime(n.sentAt)}</span>
              <span className="font-medium">{n.title}</span>
              {Object.entries(n.reasons).map(([reason, count]) => (
                <Badge key={reason}>
                  {reasonLabels[reason] ?? reason}
                  {reason !== 'test' && ` ${count}`}
                </Badge>
              ))}
              {n.ok ? (
                <Badge tone="green">gesendet</Badge>
              ) : (
                <Badge tone="red" title={n.error ?? undefined}>
                  Fehler
                </Badge>
              )}
              {!n.ok && n.error && (
                <span className="w-full text-xs text-red-600 dark:text-red-400">{n.error}</span>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
