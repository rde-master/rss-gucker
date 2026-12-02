import { useState, type FormEvent } from 'react';
import {
  MAX_FEED_FILTERS,
  type Category,
  type Feed,
  type FeedCandidate,
  type FeedFilterRule,
} from '@rss-gucker/shared';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  ErrorText,
  Field,
  Input,
  Select,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatInterval, intervalOptions } from '../../lib/format';
import { useFeedMutations, useMe } from '../../lib/queries';

const formatNames: Record<FeedCandidate['format'], string> = {
  rss: 'RSS',
  atom: 'Atom',
  rdf: 'RSS 1.0',
  json: 'JSON Feed',
};

function IntervalSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const me = useMe();
  const global = me.data?.settings.fetchIntervalMinutes ?? 30;
  return (
    <Select
      id={id}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">Standard ({formatInterval(global)})</option>
      {intervalOptions.map((m) => (
        <option key={m} value={m}>
          alle {formatInterval(m)}
        </option>
      ))}
    </Select>
  );
}

export function AddFeedDialog({
  open,
  onClose,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  categories: Category[];
}) {
  const { discover, create } = useFeedMutations();
  const [url, setUrl] = useState('');
  const [candidates, setCandidates] = useState<FeedCandidate[] | null>(null);
  const [selected, setSelected] = useState<string>('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [title, setTitle] = useState('');
  const [interval, setIntervalMinutes] = useState<number | null>(null);

  const reset = () => {
    setUrl('');
    setCandidates(null);
    setSelected('');
    setTitle('');
    setIntervalMinutes(null);
    setCategoryId('');
    discover.reset();
    create.reset();
  };
  const close = () => {
    reset();
    onClose();
  };

  const search = (e: FormEvent) => {
    e.preventDefault();
    create.reset();
    discover.mutate(url, {
      onSuccess: (found) => {
        setCandidates(found);
        setSelected(found[0]?.url ?? '');
      },
    });
  };

  const effectiveCategory = categoryId === '' ? categories[0]?.id : categoryId;
  const add = () => {
    if (!selected || !effectiveCategory) return;
    create.mutate(
      {
        url: selected,
        categoryId: effectiveCategory,
        intervalMinutes: interval,
        ...(title.trim() ? { title } : {}),
      },
      { onSuccess: close },
    );
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Feed hinzufügen"
      wide
      footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          <Button
            variant="primary"
            onClick={add}
            disabled={!selected || !effectiveCategory}
            busy={create.isPending}
          >
            Hinzufügen
          </Button>
        </>
      }
    >
      <form onSubmit={search} className="flex items-end gap-2">
        <div className="flex-1">
          <Field label="Adresse der Website oder des Feeds">
            {(id) => (
              <Input
                id={id}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="z. B. heise.de oder https://example.com/feed.xml"
                inputMode="url"
                autoFocus
                required
              />
            )}
          </Field>
        </div>
        <Button type="submit" busy={discover.isPending}>
          Suchen
        </Button>
      </form>

      <div className="mt-4 space-y-4">
        <ErrorText>{discover.isError && errorMessage(discover.error)}</ErrorText>
        {candidates && candidates.length === 0 && (
          <ErrorText>Unter dieser Adresse wurde kein Feed gefunden.</ErrorText>
        )}
        {candidates && candidates.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-medium">
              {candidates.length === 1
                ? 'Gefundener Feed'
                : `${candidates.length} Feeds gefunden – bitte wählen`}
            </legend>
            {candidates.map((c) => (
              <label
                key={c.url}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 ${
                  selected === c.url
                    ? 'border-brand-500 bg-brand-500/5'
                    : 'border-stone-200 hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800/50'
                }`}
              >
                <input
                  type="radio"
                  name="feed"
                  value={c.url}
                  checked={selected === c.url}
                  onChange={() => setSelected(c.url)}
                  className="mt-1 accent-brand-600"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {c.title} <Badge>{formatNames[c.format]}</Badge>
                    <span className="text-xs font-normal text-stone-500">
                      {c.itemCount} Einträge
                    </span>
                  </span>
                  <span className="block truncate text-xs text-stone-500 dark:text-stone-400">
                    {c.url}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {candidates && candidates.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kategorie">
              {(id) => (
                <Select
                  id={id}
                  value={effectiveCategory ?? ''}
                  onChange={(e) => setCategoryId(Number(e.target.value))}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Abrufintervall">
              {(id) => <IntervalSelect id={id} value={interval} onChange={setIntervalMinutes} />}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Eigener Titel (optional)">
                {(id) => (
                  <Input
                    id={id}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={candidates.find((c) => c.url === selected)?.title}
                  />
                )}
              </Field>
            </div>
          </div>
        )}
        <ErrorText>{create.isError && errorMessage(create.error)}</ErrorText>
      </div>
    </Dialog>
  );
}

type DraftRule = FeedFilterRule & { key: number };
let ruleKey = 0;
const toDraftRules = (rules: FeedFilterRule[]): DraftRule[] =>
  rules.map((r) => ({ ...r, key: ++ruleKey }));

/** Filterregeln eines Feeds bearbeiten: Feld, Art und Suchtext je Zeile. */
function FilterRulesEditor({
  rules,
  onChange,
  filteredCount,
}: {
  rules: DraftRule[];
  onChange: (rules: DraftRule[]) => void;
  filteredCount: number;
}) {
  const update = (key: number, patch: Partial<FeedFilterRule>) =>
    onChange(rules.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-stone-700 dark:text-stone-300">Filter</legend>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        Treffer erscheinen nicht in der Übersicht, sondern nur unter „Gefiltert“. „Titel/Text“ prüft
        Titel und Anriss. Die Regeln gelten auch für bereits abgerufene Einträge;
        Groß-/Kleinschreibung spielt keine Rolle.
        {filteredCount > 0 && ` Derzeit ${filteredCount} gefiltert.`}
      </p>
      {rules.length > 0 && (
        <ul className="space-y-2">
          {rules.map((rule, i) => (
            <li
              key={rule.key}
              data-testid="filterregel"
              className="grid grid-cols-[1fr_1fr_auto] gap-2 rounded-lg border border-stone-200 p-2 dark:border-stone-800"
            >
              <Select
                aria-label={`Regel ${i + 1}: Feld`}
                value={rule.field}
                onChange={(e) =>
                  update(rule.key, { field: e.target.value as FeedFilterRule['field'] })
                }
              >
                <option value="title">Titel</option>
                <option value="text">Titel/Text</option>
              </Select>
              <Select
                aria-label={`Regel ${i + 1}: Art`}
                value={rule.match}
                onChange={(e) =>
                  update(rule.key, { match: e.target.value as FeedFilterRule['match'] })
                }
              >
                <option value="prefix">beginnt mit</option>
                <option value="contains">enthält</option>
              </Select>
              <Input
                aria-label={`Regel ${i + 1}: Suchtext`}
                className="order-4 col-span-3"
                value={rule.value}
                maxLength={200}
                placeholder="z. B. Anzeige:"
                onChange={(e) => update(rule.key, { value: e.target.value })}
              />
              <Button
                variant="ghost"
                className="order-3"
                aria-label={`Regel ${i + 1} entfernen`}
                title="Regel entfernen"
                onClick={() => onChange(rules.filter((r) => r.key !== rule.key))}
              >
                <span aria-hidden="true" className="text-base leading-none">
                  ×
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button
        size="sm"
        disabled={rules.length >= MAX_FEED_FILTERS}
        onClick={() =>
          onChange([...rules, { key: ++ruleKey, field: 'title', match: 'prefix', value: '' }])
        }
      >
        Regel hinzufügen
      </Button>
    </fieldset>
  );
}

export function EditFeedDialog({
  feed,
  onClose,
  categories,
}: {
  feed: Feed | null;
  onClose: () => void;
  categories: Category[];
}) {
  const { update } = useFeedMutations();
  const [draft, setDraft] = useState<{
    title: string;
    categoryId: number;
    interval: number | null;
    notify: boolean;
    paused: boolean;
    filters: DraftRule[];
  } | null>(null);
  const current =
    draft ??
    (feed && {
      title: feed.customTitle ?? '',
      categoryId: feed.categoryId,
      interval: feed.intervalMinutes,
      notify: feed.notify,
      paused: feed.paused,
      filters: toDraftRules(feed.filters),
    });

  const close = () => {
    setDraft(null);
    update.reset();
    onClose();
  };
  const set = (patch: Partial<NonNullable<typeof current>>) =>
    current && setDraft({ ...current, ...patch });

  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!feed || !current) return;
    update.mutate(
      {
        id: feed.id,
        title: current.title.trim() || null,
        categoryId: current.categoryId,
        intervalMinutes: current.interval,
        notify: current.notify,
        paused: current.paused,
        // Leere Zeilen verwerfen.
        filters: current.filters
          .filter((r) => r.value.trim())
          .map(({ field, match, value }) => ({ field, match, value: value.trim() })),
      },
      { onSuccess: close },
    );
  };

  return (
    <Dialog
      open={!!feed}
      onClose={close}
      title="Feed bearbeiten"
      footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          <Button variant="primary" onClick={() => save()} busy={update.isPending}>
            Speichern
          </Button>
        </>
      }
    >
      {feed && current && (
        <form onSubmit={save} className="space-y-4">
          <p className="truncate text-xs text-stone-500 dark:text-stone-400">{feed.url}</p>
          <Field label="Titel" hint={`Leer lassen für den Titel aus dem Feed: „${feed.feedTitle}“`}>
            {(id) => (
              <Input
                id={id}
                value={current.title}
                onChange={(e) => set({ title: e.target.value })}
                placeholder={feed.feedTitle}
              />
            )}
          </Field>
          <Field label="Kategorie">
            {(id) => (
              <Select
                id={id}
                value={current.categoryId}
                onChange={(e) => set({ categoryId: Number(e.target.value) })}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Abrufintervall">
            {(id) => (
              <IntervalSelect
                id={id}
                value={current.interval}
                onChange={(interval) => set({ interval })}
              />
            )}
          </Field>
          <Checkbox
            label="Benachrichtigen"
            hint="Neue Einträge dieses Feeds per Pushover melden (Einrichtung unter Benachrichtigungen)."
            checked={current.notify}
            onChange={(e) => set({ notify: e.target.checked })}
          />
          <Checkbox
            label="Pausiert"
            hint="Pausierte Feeds werden nicht abgerufen."
            checked={current.paused}
            onChange={(e) => set({ paused: e.target.checked })}
          />
          <FilterRulesEditor
            rules={current.filters}
            onChange={(filters) => set({ filters })}
            filteredCount={feed.filteredCount}
          />
          <ErrorText>{update.isError && errorMessage(update.error)}</ErrorText>
        </form>
      )}
    </Dialog>
  );
}
