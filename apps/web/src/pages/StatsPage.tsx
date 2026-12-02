import type { FeedHealth, FeedStat, UserStats } from '@rss-gucker/shared';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Heatmap } from '../components/charts/Heatmap';
import { LineChart } from '../components/charts/LineChart';
import { OutcomeBar } from '../components/charts/OutcomeBar';
import { Badge, Card, ErrorText, PageHeader, Spinner } from '../components/ui';
import { errorMessage } from '../lib/api';
import { formatDateTime, formatRelative, percent } from '../lib/format';
import { useNow } from '../lib/useNow';
import { useMe, useStats, useSystemStats } from '../lib/queries';

const RANGES = [
  { days: 7, label: '7 Tage' },
  { days: 30, label: '30 Tage' },
  { days: 90, label: '90 Tage' },
  { days: 365, label: '1 Jahr' },
];

function isoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function rangeFor(days: number) {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - (days - 1));
  return { from: isoDay(from), to: isoDay(to) };
}

const num = (n: number) => n.toLocaleString('de-DE');
const bytes = (n: number) =>
  n < 1024 * 1024
    ? `${Math.round(n / 1024).toLocaleString('de-DE')} kB`
    : `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card className="p-4" role="group" aria-label={label}>
      <p className="text-xs font-medium text-stone-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-stone-500">{hint}</p>}
    </Card>
  );
}

function Section({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  const id = useId();
  return (
    <Card className="min-w-0 p-5" role="region" aria-labelledby={id}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="font-semibold">
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </Card>
  );
}

function Toggle<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg border border-stone-200 p-0.5 dark:border-stone-700"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium ${o.value === value ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'text-stone-600 dark:text-stone-400'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Rangliste mit Inline-Balken (ein Farbton, Länge = Wert). */
function Ranking({
  rows,
  label,
}: {
  rows: { key: string; name: string; color: string; fetched: number; readRate: number | null }[];
  label: string;
}) {
  const [sort, setSort] = useState<'fetched' | 'rate'>('fetched');
  const sorted = [...rows].sort((a, b) =>
    sort === 'fetched' ? b.fetched - a.fetched : (b.readRate ?? -1) - (a.readRate ?? -1),
  );
  const maxFetched = Math.max(1, ...rows.map((r) => r.fetched));
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Toggle
          label={`${label} sortieren`}
          value={sort}
          onChange={setSort}
          options={[
            { value: 'fetched', label: 'Nach Menge' },
            { value: 'rate', label: 'Nach Lesequote' },
          ]}
        />
      </div>
      {sorted.length === 0 && <p className="text-sm text-stone-500">Keine Daten im Zeitraum.</p>}
      <table className="w-full text-sm">
        <thead className="sr-only">
          <tr>
            <th>{label}</th>
            <th>{sort === 'fetched' ? 'Abgerufen' : 'Lesequote'}</th>
            <th>Abgerufen</th>
            <th>Lesequote</th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, 12).map((r) => {
            const share = sort === 'fetched' ? r.fetched / maxFetched : (r.readRate ?? 0);
            return (
              <tr key={r.key}>
                <td className="max-w-0 py-1.5 pr-3">
                  <span className="flex items-center gap-2">
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: r.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{r.name}</span>
                  </span>
                </td>
                <td className="w-1/4 py-1.5 pr-3 sm:w-2/5">
                  <span className="block h-2 rounded-[4px] bg-stone-100 dark:bg-stone-800">
                    <span
                      className="block h-2 rounded-[4px]"
                      style={{
                        width: `${Math.max(share * 100, share > 0 ? 2 : 0)}%`,
                        backgroundColor: 'var(--chart-bar)',
                      }}
                    />
                  </span>
                </td>
                <td className="w-16 py-1.5 text-right tabular-nums">{num(r.fetched)}</td>
                <td className="w-16 py-1.5 text-right text-stone-500 tabular-nums">
                  {percent(r.readRate)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-stone-500">
        Spalten: abgerufene Einträge · Lesequote (gelesen an allen abgerufenen)
      </p>
    </div>
  );
}

const STALE_DAYS = 14;

function HealthTable({ rows }: { rows: FeedHealth[] }) {
  const now = useNow();
  const sorted = [...rows].sort(
    (a, b) => (b.errorRate ?? 0) - (a.errorRate ?? 0) || a.title.localeCompare(b.title),
  );
  if (rows.length === 0) return <p className="text-sm text-stone-500">Noch keine Feeds.</p>;
  return (
    <div
      className="overflow-x-auto"
      tabIndex={0}
      role="group"
      aria-label="Feed-Gesundheit (waagerecht scrollbar)"
    >
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs text-stone-500">
          <tr>
            <th className="py-1.5 pr-3 font-medium">Feed</th>
            <th className="py-1.5 pr-3 text-right font-medium">Abrufe</th>
            <th className="py-1.5 pr-3 font-medium">Fehlerquote</th>
            <th className="py-1.5 pr-3 text-right font-medium">Ø Dauer</th>
            <th className="py-1.5 pr-3 text-right font-medium">Volltext</th>
            <th className="py-1.5 pr-3 font-medium">Letzter Erfolg</th>
            <th className="py-1.5 font-medium">Letzter neuer Eintrag</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
          {sorted.map((h) => {
            const stale =
              !h.lastNewEntryAt ||
              now - new Date(h.lastNewEntryAt).getTime() > STALE_DAYS * 86_400_000;
            return (
              <tr key={h.feedId}>
                <td className="max-w-56 truncate py-1.5 pr-3" title={h.lastError ?? undefined}>
                  {h.title}
                  {h.paused && <span className="ml-1 text-xs text-stone-500">(pausiert)</span>}
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{num(h.runs)}</td>
                <td className="py-1.5 pr-3">
                  {h.errorRate === null ? (
                    '–'
                  ) : h.errorRate >= 0.2 ? (
                    <Badge tone="red" title={h.lastError ?? undefined}>
                      ⚠ {percent(h.errorRate)} Fehler
                    </Badge>
                  ) : h.errorRate > 0 ? (
                    <Badge tone="amber">{percent(h.errorRate)}</Badge>
                  ) : (
                    <Badge tone="green">✓ 0 %</Badge>
                  )}
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">
                  {h.avgDurationMs === null ? '–' : `${h.avgDurationMs} ms`}
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{percent(h.fulltextRate)}</td>
                <td className="py-1.5 pr-3" title={formatDateTime(h.lastSuccessAt)}>
                  {formatRelative(h.lastSuccessAt)}
                </td>
                <td className="py-1.5">
                  {stale ? (
                    <Badge
                      tone="amber"
                      title={h.lastNewEntryAt ? formatDateTime(h.lastNewEntryAt) : undefined}
                    >
                      {h.lastNewEntryAt
                        ? `seit ${formatRelative(h.lastNewEntryAt).replace('vor ', '')} nichts`
                        : 'noch nie'}
                    </Badge>
                  ) : (
                    <span title={formatDateTime(h.lastNewEntryAt)}>
                      {formatRelative(h.lastNewEntryAt)}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DefList({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-stone-500">{k}</dt>
          <dd className="text-right font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const viewLabels: Record<string, string> = {
  overview: 'Übersicht',
  seen: 'Gesehen',
  read: 'Gelesen',
  later: 'Später lesen',
  filtered: 'Gefiltert',
};
const reasonLabels: Record<string, string> = {
  feed: 'Feed',
  keyword: 'Stichwort',
  ai: 'KI-Relevanz',
  test: 'Test',
};

function DailyTable({ s }: { s: UserStats }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-stone-600 dark:text-stone-400">
        Als Tabelle anzeigen
      </summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <table className="w-full text-right tabular-nums">
          <thead className="sticky top-0 bg-white text-xs text-stone-500 dark:bg-stone-900">
            <tr>
              <th className="py-1 text-left font-medium">Tag</th>
              <th className="py-1 font-medium">Abgerufen</th>
              <th className="py-1 font-medium">Gesehen</th>
              <th className="py-1 font-medium">Gelesen</th>
            </tr>
          </thead>
          <tbody>
            {[...s.daily].reverse().map((d) => (
              <tr key={d.day} className="border-t border-stone-200 dark:border-stone-800">
                <td className="py-1 text-left">
                  {new Date(`${d.day}T12:00:00`).toLocaleDateString('de-DE', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'numeric',
                  })}
                </td>
                <td>{d.fetched}</td>
                <td>{d.seen}</td>
                <td>{d.read}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function SystemSection({ from, to }: { from: string; to: string }) {
  const sys = useSystemStats(from, to, true);
  if (!sys.data) return null;
  const d = sys.data;
  return (
    <Section title="System (alle Nutzer)" aside={<Badge tone="amber">Nur für Admins</Badge>}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile
          label="Datenbank"
          value={bytes(d.databaseBytes)}
          hint={`${num(d.entries)} Einträge`}
        />
        <Tile
          label="Bildspeicher"
          value={bytes(d.images.bytes)}
          hint={`${num(d.images.count)} Bilder`}
        />
        <Tile
          label="Abrufe im Zeitraum"
          value={num(d.fetch.runs)}
          hint={`${num(d.fetch.errors)} Fehler · ${num(d.fetch.newEntries)} neue Einträge`}
        />
        <Tile
          label="Nutzer"
          value={num(d.users)}
          hint={`${num(d.activeUsers)} aktiv · ${num(d.feeds)} Feeds`}
        />
      </div>
      <div className="mt-4">
        <DefList
          items={[
            ['Anmeldungen / Fehlversuche', `${num(d.logins)} / ${num(d.loginsFailed)}`],
            ['API- / MCP-Aufrufe', `${num(d.apiCalls)} / ${num(d.mcpCalls)}`],
            ['Rohereignisse (letzte 30 Tage)', num(d.rawEvents)],
            [
              'Tageswerte verdichtet bis',
              d.rolledUpUntil
                ? new Date(`${d.rolledUpUntil}T12:00:00`).toLocaleDateString('de-DE')
                : '–',
            ],
          ]}
        />
      </div>
    </Section>
  );
}

export function StatsPage() {
  const me = useMe();
  const [days, setDays] = useState(30);
  const { from, to } = useMemo(() => rangeFor(days), [days]);
  const stats = useStats(from, to);
  const s = stats.data;

  const feedRows = (s?.feeds ?? []).map((f: FeedStat) => ({
    key: String(f.feedId),
    name: f.title,
    color: f.color,
    fetched: f.fetched,
    readRate: f.readRate,
  }));
  const catRows = (s?.categories ?? []).map((c) => ({
    key: String(c.categoryId),
    name: c.name,
    color: c.color,
    fetched: c.fetched,
    readRate: c.readRate,
  }));

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Statistik"
        description="Was abgerufen, gesehen und gelesen wurde – die Zahlen bleiben auch nach dem Löschen alter Einträge erhalten."
        actions={
          <Toggle
            label="Zeitraum"
            value={String(days)}
            onChange={(v) => setDays(Number(v))}
            options={RANGES.map((r) => ({ value: String(r.days), label: r.label }))}
          />
        }
      />
      {stats.isPending && <Spinner />}
      {stats.isError && <ErrorText>{errorMessage(stats.error)}</ErrorText>}
      {s && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Ungelesen jetzt" value={num(s.kpis.unreadNow)} />
            <Tile
              label="Neue Einträge"
              value={num(s.kpis.fetched)}
              hint={`im Zeitraum (${s.range.days} Tage)`}
            />
            <Tile
              label="Lesequote"
              value={percent(s.kpis.readRate)}
              hint="gelesen an allen abgerufenen"
            />
            <Tile
              label="Bildspeicher"
              value={bytes(s.images.bytes)}
              hint={`${num(s.images.count)} Bilder`}
            />
          </div>

          <Section title="Ausgang der abgerufenen Einträge">
            <OutcomeBar outcome={s.kpis.outcome} />
          </Section>

          <Section title="Verlauf pro Tag">
            <LineChart
              title="Abgerufen, gesehen und gelesen pro Tag"
              days={s.daily.map((d) => d.day)}
              series={[
                {
                  key: 'fetched',
                  label: 'Abgerufen',
                  color: 'var(--chart-fetched)',
                  values: s.daily.map((d) => d.fetched),
                },
                {
                  key: 'seen',
                  label: 'Gesehen',
                  color: 'var(--chart-seen)',
                  values: s.daily.map((d) => d.seen),
                },
                {
                  key: 'read',
                  label: 'Gelesen',
                  color: 'var(--chart-read)',
                  values: s.daily.map((d) => d.read),
                },
              ]}
            />
            <DailyTable s={s} />
          </Section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Feeds">
              <Ranking rows={feedRows} label="Feeds" />
            </Section>
            <Section title="Kategorien">
              <Ranking rows={catRows} label="Kategorien" />
            </Section>
          </div>

          <Section title="Leseverhalten nach Wochentag und Uhrzeit">
            <Heatmap data={s.heatmap} title="Gelesene Einträge nach Wochentag und Uhrzeit" />
          </Section>

          <Section title="Feed-Gesundheit">
            <HealthTable rows={s.health} />
          </Section>

          <div className="grid gap-6 lg:grid-cols-3">
            <Section title="Nutzung">
              <DefList
                items={[
                  ['Anmeldungen', num(s.usage.logins)],
                  ['Fehlversuche', num(s.usage.loginsFailed)],
                  ['Suchanfragen', num(s.usage.searches)],
                  ...Object.entries(viewLabels).map(([k, label]): [string, ReactNode] => [
                    `Ansicht ${label}`,
                    num(s.usage.views[k] ?? 0),
                  ]),
                  ['Als ungelesen markiert', num(s.activity.unreadMarked)],
                  ['Später lesen vorgemerkt', num(s.activity.readLater)],
                  ['Extern geöffnet', num(s.activity.external)],
                  ['Alle als gelesen', num(s.activity.markAllRead)],
                  ['Gelöscht (Aufbewahrung)', num(s.activity.deleted)],
                ]}
              />
            </Section>
            <Section title="Schnittstellen">
              <DefList
                items={[
                  ['API-Aufrufe', num(s.interfaces.api)],
                  ['MCP-Aufrufe', num(s.interfaces.mcp)],
                  ['Widget-Aufrufe', num(s.interfaces.widget)],
                  ['KI-Ergebnisse gespeichert', num(s.interfaces.aiSaved)],
                  ['Volltext erfolgreich', `${num(s.fulltext.ok)} von ${num(s.fulltext.total)}`],
                ]}
              />
            </Section>
            <Section title="Benachrichtigungen">
              <DefList
                items={[
                  ['Nachrichten gesendet', num(s.notifications.sent)],
                  ['Gemeldete Einträge', num(s.notifications.entries)],
                  ['Fehlgeschlagen', num(s.notifications.failed)],
                  ...Object.entries(reasonLabels).map(([k, label]): [string, ReactNode] => [
                    `Auslöser ${label}`,
                    num(s.notifications.byReason[k] ?? 0),
                  ]),
                ]}
              />
            </Section>
          </div>

          {me.data?.role === 'admin' && <SystemSection from={from} to={to} />}
        </>
      )}
    </section>
  );
}
