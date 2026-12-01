import {
  RETENTION_MAX_DAYS,
  RETENTION_MIN_DAYS,
  themeLabels,
  themes,
  type Theme,
} from '@rss-gucker/shared';
import { useState } from 'react';
import {
  Card,
  ErrorText,
  Field,
  Input,
  PageHeader,
  Select,
  SuccessText,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatInterval, intervalOptions } from '../../lib/format';
import { useMe, useUpdateSettings } from '../../lib/queries';
import { useTheme } from '../../lib/theme';

export function SettingsPage() {
  const me = useMe();
  const update = useUpdateSettings();
  const { setTheme } = useTheme();
  const settings = me.data?.settings;
  const [entryDays, setEntryDays] = useState<string | null>(null);
  const [imageDays, setImageDays] = useState<string | null>(null);
  if (!settings) return null;

  const saveDays = (
    field: 'entryRetentionDays' | 'imageRetentionDays',
    raw: string | null,
    reset: () => void,
  ) => {
    if (raw === null) return;
    const value = Number(raw);
    if (Number.isInteger(value) && value !== settings[field])
      update.mutate({ [field]: value }, { onSuccess: reset });
    else reset();
  };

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
        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Einträge aufbewahren (Tage)"
            hint="Ab dem Abruf; „Später lesen“ bleibt immer erhalten."
          >
            {(id) => (
              <Input
                id={id}
                type="number"
                min={RETENTION_MIN_DAYS}
                max={RETENTION_MAX_DAYS}
                value={entryDays ?? settings.entryRetentionDays}
                onChange={(e) => setEntryDays(e.target.value)}
                onBlur={() => saveDays('entryRetentionDays', entryDays, () => setEntryDays(null))}
              />
            )}
          </Field>
          <Field label="Bilder aufbewahren (Tage)" hint="Danach erscheint der Eintrag ohne Bild.">
            {(id) => (
              <Input
                id={id}
                type="number"
                min={RETENTION_MIN_DAYS}
                max={RETENTION_MAX_DAYS}
                value={imageDays ?? settings.imageRetentionDays}
                onChange={(e) => setImageDays(e.target.value)}
                onBlur={() => saveDays('imageRetentionDays', imageDays, () => setImageDays(null))}
              />
            )}
          </Field>
        </div>
        <ErrorText>{update.isError && errorMessage(update.error)}</ErrorText>
        <SuccessText>{update.isSuccess && 'Gespeichert.'}</SuccessText>
      </Card>
    </section>
  );
}
