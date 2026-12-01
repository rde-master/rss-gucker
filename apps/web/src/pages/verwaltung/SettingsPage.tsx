import { themeLabels, themes, type Theme } from '@rss-gucker/shared';
import { Card, ErrorText, Field, PageHeader, Select, SuccessText } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatInterval, intervalOptions } from '../../lib/format';
import { useMe, useUpdateSettings } from '../../lib/queries';
import { useTheme } from '../../lib/theme';

export function SettingsPage() {
  const me = useMe();
  const update = useUpdateSettings();
  const { setTheme } = useTheme();
  const settings = me.data?.settings;
  if (!settings) return null;

  return (
    <section>
      <PageHeader title="Einstellungen" description="Gelten für dein Konto auf allen Geräten." />
      <Card className="max-w-xl space-y-5 p-5">
        <Field label="Abrufintervall" hint="Gilt für alle Feeds ohne eigenes Intervall.">
          {(id) => (
            <Select
              id={id}
              value={settings.fetchIntervalMinutes}
              onChange={(e) => update.mutate({ fetchIntervalMinutes: Number(e.target.value) })}
            >
              {intervalOptions.map((m) => (
                <option key={m} value={m}>
                  alle {formatInterval(m)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Farbthema" hint="„Auto“ folgt der Einstellung des Geräts.">
          {(id) => (
            <Select
              id={id}
              value={settings.theme}
              onChange={(e) => {
                const theme = e.target.value as Theme;
                setTheme(theme);
                update.mutate({ theme });
              }}
            >
              {themes.map((t) => (
                <option key={t} value={t}>
                  {themeLabels[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <ErrorText>{update.isError && errorMessage(update.error)}</ErrorText>
        <SuccessText>{update.isSuccess && 'Gespeichert.'}</SuccessText>
      </Card>
    </section>
  );
}
