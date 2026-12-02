import {
  SNIPPET_MARK_END,
  SNIPPET_MARK_START,
  type EntryState,
  type SearchHit,
} from '@rss-gucker/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { FeedIcon } from '../components/entries/FeedIcon';
import { EntryPopup } from '../components/entries/EntryPopup';
import {
  Button,
  EmptyState,
  ErrorText,
  Input,
  PageHeader,
  Select,
  Spinner,
} from '../components/ui';
import { errorMessage } from '../lib/api';
import { SEARCH_PAGE_SIZE, searchEntries, type SearchParams } from '../lib/entries';
import { formatDateTime, formatRelative } from '../lib/format';
import { useCategories, useFeeds } from '../lib/queries';

const stateLabels: Record<EntryState, string> = {
  unread: 'ungelesen',
  seen: 'gesehen',
  read: 'gelesen',
};

/** Ausschnitt mit markierten Treffern (Markierungszeichen kommen vom Server, Inhalt ist reiner Text). */
function Snippet({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest.length > 0) {
    const start = rest.indexOf(SNIPPET_MARK_START);
    if (start < 0) {
      parts.push(rest);
      break;
    }
    const end = rest.indexOf(SNIPPET_MARK_END, start);
    parts.push(rest.slice(0, start));
    const hit = rest.slice(start + 1, end < 0 ? undefined : end);
    parts.push(
      <mark
        key={key++}
        className="rounded-sm bg-amber-200 px-0.5 text-stone-900 dark:bg-amber-500/30 dark:text-amber-100"
      >
        {hit}
      </mark>,
    );
    rest = end < 0 ? '' : rest.slice(end + 1);
  }
  return <>{parts}</>;
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const categories = useCategories();
  const feeds = useFeeds();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(params.get('q') ?? '');
  const [popupId, setPopupId] = useState<number | null>(null);

  const filters: Omit<SearchParams, 'q'> = {
    categoryId: Number(params.get('kategorie')) || undefined,
    feedId: Number(params.get('feed')) || undefined,
    state: (params.get('zustand') as SearchParams['state']) || undefined,
    sort: params.get('sortierung') === 'datum' ? 'date' : 'relevance',
  };
  const q = useDebounced(text.trim(), 300);

  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (q) next.set('q', q);
    else next.delete('q');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [q, params, setParams]);

  const searchParams: SearchParams = { q, ...filters };
  const query = useInfiniteQuery({
    queryKey: ['search', searchParams],
    queryFn: ({ pageParam }) => searchEntries(searchParams, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total && last.items.length === SEARCH_PAGE_SIZE ? loaded : undefined;
    },
    enabled: q.length > 0,
  });
  const hits: SearchHit[] = useMemo(
    () => query.data?.pages.flatMap((p) => p.items) ?? [],
    [query.data],
  );
  const total = query.data?.pages[0]?.total ?? 0;
  const colorOf = (id: number) => categories.data?.find((c) => c.id === id)?.color ?? '#a8a29e';

  const popupIndex = popupId === null ? -1 : hits.findIndex((h) => h.id === popupId);
  const feedsInCategory = (feeds.data ?? []).filter(
    (f) => !filters.categoryId || f.categoryId === filters.categoryId,
  );

  return (
    <section className="mx-auto max-w-4xl">
      <PageHeader title="Suche" description="Volltextsuche über alle vorhandenen Einträge." />
      <div className="space-y-3">
        <div className="relative">
          <svg
            viewBox="0 0 24 24"
            className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-stone-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <Input
            ref={inputRef}
            type="search"
            aria-label="Suchbegriff"
            placeholder="Wörter suchen – z. B. „Datenschutz Gesetz“"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="py-3 pl-10 text-base"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Select
            aria-label="Kategorie"
            value={filters.categoryId ?? ''}
            onChange={(e) => {
              const next = new URLSearchParams(params);
              if (e.target.value) next.set('kategorie', e.target.value);
              else next.delete('kategorie');
              next.delete('feed');
              setParams(next, { replace: true });
            }}
          >
            <option value="">Alle Kategorien</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Feed"
            value={filters.feedId ?? ''}
            onChange={(e) => setParam('feed', e.target.value || undefined)}
          >
            <option value="">Alle Feeds</option>
            {feedsInCategory.map((f) => (
              <option key={f.id} value={f.id}>
                {f.title}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Zustand"
            value={filters.state ?? ''}
            onChange={(e) => setParam('zustand', e.target.value || undefined)}
          >
            <option value="">Alle Zustände</option>
            <option value="unread">Ungelesen</option>
            <option value="seen">Gesehen</option>
            <option value="read">Gelesen</option>
            <option value="later">Später lesen</option>
          </Select>
          <Select
            aria-label="Sortierung"
            value={filters.sort === 'date' ? 'datum' : ''}
            onChange={(e) => setParam('sortierung', e.target.value || undefined)}
          >
            <option value="">Nach Relevanz</option>
            <option value="datum">Nach Datum</option>
          </Select>
        </div>
      </div>

      <div className="mt-6">
        {!q && (
          <EmptyState title="Suchbegriff eingeben">
            Gesucht wird in Titel und Text aller Einträge, auch in Wortanfängen.
          </EmptyState>
        )}
        {q && query.isPending && (
          <div className="flex justify-center py-10 text-stone-500">
            <Spinner />
          </div>
        )}
        {query.isError && <ErrorText>{errorMessage(query.error)}</ErrorText>}
        {q && query.isSuccess && (
          <p className="mb-3 text-sm text-stone-500" role="status">
            {total === 0 ? 'Keine Treffer' : total === 1 ? '1 Treffer' : `${total} Treffer`}
          </p>
        )}
        <ul className="space-y-2.5">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => setPopupId(hit.id)}
                className="w-full rounded-xl border-2 bg-white px-4 py-3 text-left transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none dark:bg-stone-900"
                style={{ borderColor: colorOf(hit.categoryId) }}
              >
                <span className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                  <FeedIcon
                    title={hit.feedTitle}
                    color={colorOf(hit.categoryId)}
                    iconUrl={hit.feedIconUrl}
                    className="size-5 text-[10px]"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">{hit.feedTitle}</span>
                  <span>
                    {stateLabels[hit.state]}
                    {hit.readLater && ' · vorgemerkt'}
                    {hit.filtered && ' · gefiltert'}
                  </span>
                  <time
                    dateTime={hit.publishedAt ?? hit.fetchedAt}
                    title={formatDateTime(hit.publishedAt ?? hit.fetchedAt)}
                  >
                    {formatRelative(hit.publishedAt ?? hit.fetchedAt)}
                  </time>
                </span>
                <span className="mt-1 block font-semibold">{hit.title}</span>
                {hit.snippet && (
                  <span className="mt-1 block text-sm text-stone-600 dark:text-stone-400">
                    <Snippet text={hit.snippet} />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        {query.hasNextPage && (
          <div className="mt-4 flex justify-center">
            <Button onClick={() => void query.fetchNextPage()} busy={query.isFetchingNextPage}>
              Weitere Treffer
            </Button>
          </div>
        )}
      </div>

      <EntryPopup
        entryId={popupId}
        hasPrev={popupIndex > 0}
        hasNext={popupIndex >= 0 && popupIndex < hits.length - 1}
        onPrev={() => setPopupId(hits[popupIndex - 1]?.id ?? null)}
        onNext={() => setPopupId(hits[popupIndex + 1]?.id ?? null)}
        onClose={() => {
          setPopupId(null);
          void qc.invalidateQueries({ queryKey: ['search'] });
        }}
        onClosed={() => inputRef.current?.focus()}
        onStateChange={() => undefined}
      />
    </section>
  );
}
