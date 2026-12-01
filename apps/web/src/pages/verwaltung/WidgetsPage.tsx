import {
  generateScriptableScript,
  type Widget,
  type WidgetInput,
  type WidgetSize,
} from '@rss-gucker/shared';
import { useState, type FormEvent } from 'react';
import { CodeBlock, CopyButton } from '../../components/CopyButton';
import { useConfirm } from '../../components/ConfirmDialog';
import {
  Badge,
  Button,
  Card,
  ErrorText,
  Field,
  Input,
  PageHeader,
  Select,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDateTime, formatRelative } from '../../lib/format';
import {
  useCategories,
  useFeeds,
  useTokenMutations,
  useTokens,
  useWidgetCount,
  useWidgetMutations,
  useWidgets,
} from '../../lib/queries';

const defaults: WidgetInput = {
  name: 'Mein Widget',
  filterType: 'all',
  filterId: null,
  label: 'RSS Gucker',
  size: 'small',
  backgroundColor: '#1c1917',
  textColor: '#ffffff',
  accentColor: '#f97316',
};

const sizeLabels: Record<WidgetSize, string> = { small: 'Klein', medium: 'Mittel', large: 'Groß' };
const previewSize: Record<WidgetSize, string> = {
  small: 'h-[155px] w-[155px]',
  medium: 'h-[155px] w-[329px]',
  large: 'h-[345px] w-[329px]',
};
const countSize: Record<WidgetSize, string> = {
  small: 'text-[44px]',
  medium: 'text-[52px]',
  large: 'text-[72px]',
};

/** Vorschau, die das Scriptable-Widget nachbildet (iOS-Größen in Punkten). */
function WidgetPreview({
  input,
  count,
  filterName,
}: {
  input: WidgetInput;
  count: number | null;
  filterName: string;
}) {
  return (
    <div
      role="img"
      aria-label={`Vorschau: ${input.label}, ${count ?? '–'} ungelesen`}
      className={`flex max-w-full flex-col rounded-[22px] p-[14px] shadow-lg ${previewSize[input.size]}`}
      style={{ backgroundColor: input.backgroundColor, color: input.textColor }}
    >
      <span className="truncate text-[13px] font-semibold opacity-85">{input.label || ' '}</span>
      <span className="flex-1" />
      <span
        className={`leading-none font-bold tabular-nums ${countSize[input.size]}`}
        style={{ color: input.accentColor }}
      >
        {count ?? '–'}
      </span>
      <span className="text-[11px] opacity-70">
        {count === 1 ? 'ungelesener Eintrag' : 'ungelesene Einträge'}
      </span>
      {input.size !== 'small' && (
        <span className="mt-1.5 text-[10px] opacity-60">{filterName} · Stand jetzt</span>
      )}
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 cursor-pointer rounded border border-stone-300 dark:border-stone-700"
      />
      {label}
    </label>
  );
}

function WidgetEditor({
  widget,
  token,
  onSaved,
  onDeleted,
}: {
  widget: Widget | null;
  token: string;
  onSaved: (w: Widget) => void;
  onDeleted: () => void;
}) {
  const categories = useCategories();
  const feeds = useFeeds();
  const { create, update, remove } = useWidgetMutations();
  const [confirmElement, confirm] = useConfirm();
  const [draft, setDraft] = useState<WidgetInput>(() =>
    widget
      ? {
          name: widget.name,
          filterType: widget.filterType,
          filterId: widget.filterId,
          label: widget.label,
          size: widget.size,
          backgroundColor: widget.backgroundColor,
          textColor: widget.textColor,
          accentColor: widget.accentColor,
        }
      : defaults,
  );
  const count = useWidgetCount(widget?.id ?? null);
  const set = (patch: Partial<WidgetInput>) => setDraft((d) => ({ ...d, ...patch }));

  const filterName =
    draft.filterType === 'category'
      ? (categories.data?.find((c) => c.id === draft.filterId)?.name ?? '–')
      : draft.filterType === 'feed'
        ? (feeds.data?.find((f) => f.id === draft.filterId)?.title ?? '–')
        : 'Alle Feeds';

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (widget) update.mutate({ id: widget.id, ...draft }, { onSuccess: onSaved });
    else create.mutate(draft, { onSuccess: onSaved });
  };

  const del = async () => {
    if (!widget) return;
    const ok = await confirm({
      title: 'Widget löschen?',
      message: `„${widget.name}“ wird gelöscht. Ein bereits eingerichtetes Scriptable-Widget zeigt danach einen Fehler.`,
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (ok) remove.mutate(widget.id, { onSuccess: onDeleted });
  };

  const script =
    widget && token
      ? generateScriptableScript({
          baseUrl: window.location.origin,
          widgetId: widget.id,
          token,
          name: draft.name,
          label: draft.label,
          size: draft.size,
          backgroundColor: draft.backgroundColor,
          textColor: draft.textColor,
          accentColor: draft.accentColor,
        })
      : null;
  const mutation = widget ? update : create;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
      <form onSubmit={save} className="min-w-0 space-y-4">
        <Field label="Name (nur zur Unterscheidung)">
          {(id) => (
            <Input
              id={id}
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              required
              maxLength={50}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Zählt">
            {(id) => (
              <Select
                id={id}
                value={draft.filterType}
                onChange={(e) =>
                  set({ filterType: e.target.value as WidgetInput['filterType'], filterId: null })
                }
              >
                <option value="all">Alle ungelesenen Einträge</option>
                <option value="category">Eine Kategorie</option>
                <option value="feed">Einen Feed</option>
              </Select>
            )}
          </Field>
          {draft.filterType !== 'all' && (
            <Field label={draft.filterType === 'category' ? 'Kategorie' : 'Feed'}>
              {(id) => (
                <Select
                  id={id}
                  value={draft.filterId ?? ''}
                  onChange={(e) =>
                    set({ filterId: e.target.value ? Number(e.target.value) : null })
                  }
                  required
                >
                  <option value="">Bitte wählen</option>
                  {(draft.filterType === 'category'
                    ? (categories.data ?? []).map((c) => ({ id: c.id, name: c.name }))
                    : (feeds.data ?? []).map((f) => ({ id: f.id, name: f.title }))
                  ).map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Beschriftung">
            {(id) => (
              <Input
                id={id}
                value={draft.label}
                onChange={(e) => set({ label: e.target.value })}
                required
                maxLength={30}
              />
            )}
          </Field>
          <Field label="Größe">
            {(id) => (
              <Select
                id={id}
                value={draft.size}
                onChange={(e) => set({ size: e.target.value as WidgetSize })}
              >
                {(Object.keys(sizeLabels) as WidgetSize[]).map((s) => (
                  <option key={s} value={s}>
                    {sizeLabels[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <fieldset className="flex flex-wrap gap-4">
          <legend className="mb-2 text-sm font-medium">Farben</legend>
          <ColorField
            label="Hintergrund"
            value={draft.backgroundColor}
            onChange={(v) => set({ backgroundColor: v })}
          />
          <ColorField
            label="Text"
            value={draft.textColor}
            onChange={(v) => set({ textColor: v })}
          />
          <ColorField
            label="Zahl"
            value={draft.accentColor}
            onChange={(v) => set({ accentColor: v })}
          />
        </fieldset>
        <ErrorText>{mutation.isError && errorMessage(mutation.error)}</ErrorText>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" busy={mutation.isPending}>
            {widget ? 'Speichern' : 'Widget anlegen'}
          </Button>
          {widget && (
            <Button variant="ghost" onClick={() => void del()}>
              Löschen
            </Button>
          )}
        </div>
      </form>
      <div className="flex flex-col items-center gap-2">
        <span className="text-xs font-medium tracking-wide text-stone-500 uppercase">Vorschau</span>
        <div className="rounded-3xl bg-gradient-to-br from-sky-200 via-indigo-200 to-rose-200 p-5 dark:from-sky-900 dark:via-indigo-950 dark:to-rose-950">
          <WidgetPreview input={draft} count={count.data?.count ?? null} filterName={filterName} />
        </div>
      </div>
      {widget && (
        <div className="min-w-0 space-y-3 lg:col-span-2">
          <h3 className="font-semibold">Scriptable-Skript</h3>
          {script ? (
            <>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-stone-600 dark:text-stone-400">
                <li>In der App Scriptable ein neues Skript anlegen und den Inhalt einfügen.</li>
                <li>
                  Auf dem Home-Bildschirm ein Scriptable-Widget in der Größe „
                  {sizeLabels[draft.size]}“ hinzufügen.
                </li>
                <li>Widget bearbeiten und unter „Script“ dieses Skript wählen.</li>
              </ol>
              <CodeBlock code={script} label="Skript kopieren" />
            </>
          ) : (
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Für das Skript wird das Widget-Token gebraucht. Bitte oben ein Token erzeugen oder
              einfügen.
            </p>
          )}
        </div>
      )}
      {confirmElement}
    </div>
  );
}

export function WidgetsPage() {
  const widgets = useWidgets();
  const tokens = useTokens();
  const { create: createToken } = useTokenMutations();
  const [confirmElement, confirm] = useConfirm();
  const [token, setToken] = useState('');
  const [fresh, setFresh] = useState(false);
  const [selected, setSelected] = useState<number | 'neu' | null>(null);
  const info = tokens.data?.widget;
  const list = widgets.data ?? [];
  const current =
    selected === 'neu' ? null : (list.find((w) => w.id === selected) ?? list[0] ?? null);
  const showNew = selected === 'neu' || (widgets.isSuccess && list.length === 0);

  const generate = async () => {
    if (info) {
      const ok = await confirm({
        title: 'Neues Widget-Token erzeugen?',
        message: 'Bereits eingerichtete Widgets brauchen danach ein neues Skript.',
        confirmLabel: 'Neues Token erzeugen',
        danger: true,
      });
      if (!ok) return;
    }
    createToken.mutate('widget', {
      onSuccess: (created) => {
        setToken(created.token);
        setFresh(true);
      },
    });
  };

  return (
    <section className="space-y-6">
      <PageHeader
        title="Widgets"
        description="Anzahl ungelesener Einträge als Scriptable-Widget auf dem iPhone-Home-Bildschirm."
      />

      <Card className="min-w-0 space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Widget-Token</h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Darf ausschließlich den Zähler lesen. Wird nur einmal angezeigt und gilt für alle
              Widgets.
            </p>
          </div>
          <Button variant="primary" onClick={() => void generate()} busy={createToken.isPending}>
            {info ? 'Neues Token erzeugen' : 'Token erzeugen'}
          </Button>
        </div>
        {info && (
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Aktiv: <code className="font-mono">{info.prefix}…</code> · erzeugt{' '}
            {formatDateTime(info.createdAt)} · zuletzt benutzt{' '}
            {info.lastUsedAt ? formatRelative(info.lastUsedAt) : 'noch nie'}
          </p>
        )}
        {fresh && token ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/40">
            <code className="min-w-0 flex-1 font-mono text-xs break-all" data-testid="widget-token">
              {token}
            </code>
            <CopyButton text={token} />
          </div>
        ) : (
          info && (
            <Field label="Vorhandenes Token für das Skript einfügen (optional)">
              {(id) => (
                <Input
                  id={id}
                  value={token}
                  onChange={(e) => setToken(e.target.value.trim())}
                  placeholder="rssg_wid_…"
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
          )
        )}
        <ErrorText>{createToken.isError && errorMessage(createToken.error)}</ErrorText>
      </Card>

      <Card className="min-w-0 p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {list.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => setSelected(w.id)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${current?.id === w.id && !showNew ? 'border-brand-500 bg-brand-500/10 font-medium' : 'border-stone-300 dark:border-stone-700'}`}
            >
              {w.name} <Badge>{w.filterName}</Badge>
            </button>
          ))}
          <Button size="sm" onClick={() => setSelected('neu')}>
            Neues Widget
          </Button>
        </div>
        {showNew ? (
          <WidgetEditor
            key="neu"
            widget={null}
            token={token}
            onSaved={(w) => setSelected(w.id)}
            onDeleted={() => setSelected(null)}
          />
        ) : (
          current && (
            <WidgetEditor
              key={current.id}
              widget={current}
              token={token}
              onSaved={(w) => setSelected(w.id)}
              onDeleted={() => setSelected(null)}
            />
          )
        )}
      </Card>
      {confirmElement}
    </section>
  );
}
