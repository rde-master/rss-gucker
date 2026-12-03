import type { Category, Entry, EntryState, Grouping, ViewMode } from '@rss-gucker/shared';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGroup, motion } from 'motion/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';
import { errorMessage } from '../../lib/api';
import {
  fetchEntryPage,
  markAllRead,
  SeenQueue,
  setReadLater,
  type ListParams,
} from '../../lib/entries';
import { keys, useCategories, useEntryCounts, useMe, useUpdateSettings } from '../../lib/queries';
import { useImageRefresh } from '../../lib/useImageRefresh';
import { useConfirm } from '../ConfirmDialog';
import { Button, EmptyState, ErrorText, LoadError, Spinner } from '../ui';
import { AllCaughtUp } from './AllCaughtUp';
import { EntryCard } from './EntryCard';
import { EntryPopup } from './EntryPopup';
import { ShortcutsDialog } from './ShortcutsDialog';

export interface EntryListProps extends ListParams {
  title: string;
  description: ReactNode;
  /** Übersicht: Einträge beim Herausscrollen nach oben als „gesehen“ markieren. */
  trackSeen: boolean;
  /** „Alle als gelesen markieren“ anbieten. */
  allowMarkAll: boolean;
  emptyTitle: string;
  emptyText: string;
}

interface Group {
  category: Category | null;
  items: Entry[];
}

interface Override {
  state?: EntryState;
  readLater?: boolean;
}

const FALLBACK_COLOR = '#a8a29e';

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  shortcut,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  shortcut: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      title={`${label} (${shortcut})`}
      className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 dark:border-stone-700 dark:bg-stone-900"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-500 ${
            o.value === value
              ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
              : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || !!el.closest('input, textarea, select'));
}

export function EntryList(props: EntryListProps) {
  const { state, readLater, filtered, sort, view, trackSeen, allowMarkAll } = props;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const me = useMe();
  const updateSettings = useUpdateSettings();
  const categories = useCategories();
  const counts = useEntryCounts();
  const [confirmElement, confirm] = useConfirm();

  const [viewMode, setViewMode] = useState<ViewMode>(me.data?.settings.viewMode ?? 'list');
  const [grouping, setGrouping] = useState<Grouping>(me.data?.settings.grouping ?? 'date');
  const [overrides, setOverrides] = useState<Map<number, Override>>(() => new Map());
  const [selected, setSelected] = useState(-1);
  const [popupId, setPopupId] = useState<number | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const queryKey = useMemo(
    () => [...keys.entries, state ?? 'alle', readLater ?? 'egal', sort, view] as const,
    [state, readLater, sort, view],
  );
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) =>
      fetchEntryPage(
        {
          ...(state ? { state } : {}),
          ...(readLater !== undefined ? { readLater } : {}),
          ...(filtered ? { filtered } : {}),
          sort,
          view,
        },
        pageParam,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    // Die Liste bleibt bis zum nächsten Laden/Aktualisieren stehen.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    gcTime: 0,
  });

  const items = useMemo(() => {
    const seen = new Set<number>();
    return (query.data?.pages ?? [])
      .flatMap((p) => p.items)
      .filter((e) => !seen.has(e.id) && seen.add(e.id));
  }, [query.data]);
  const snapshotId = query.data?.pages[0]?.snapshotId ?? 0;
  useImageRefresh(items, queryKey);

  const categoryById = useMemo(
    () => new Map((categories.data ?? []).map((c) => [c.id, c])),
    [categories.data],
  );
  const colorOf = useCallback(
    (id: number) => categoryById.get(id)?.color ?? FALLBACK_COLOR,
    [categoryById],
  );

  const groups: Group[] = useMemo(() => {
    if (grouping === 'date') return [{ category: null, items }];
    const ordered = [...(categories.data ?? [])].sort((a, b) => a.position - b.position);
    return ordered
      .map((category) => ({ category, items: items.filter((e) => e.categoryId === category.id) }))
      .filter((g) => g.items.length > 0);
  }, [grouping, items, categories.data]);
  const displayOrder = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const effectiveState = useCallback(
    (e: Entry) => overrides.get(e.id)?.state ?? e.state,
    [overrides],
  );
  const effectiveLater = useCallback(
    (e: Entry) => overrides.get(e.id)?.readLater ?? e.readLater,
    [overrides],
  );
  /** Gedimmt, sobald ein Eintrag nicht mehr zur Liste passt (bleibt bis zum Neuladen stehen). */
  const isDimmed = useCallback(
    (e: Entry) =>
      state
        ? effectiveState(e) !== state
        : readLater !== undefined && effectiveLater(e) !== readLater,
    [state, readLater, effectiveState, effectiveLater],
  );
  const setEntryState = useCallback((id: number, next: EntryState) => {
    setOverrides((prev) => new Map(prev).set(id, { ...prev.get(id), state: next }));
  }, []);
  const setEntryLater = useCallback((id: number, value: boolean) => {
    setOverrides((prev) => new Map(prev).set(id, { ...prev.get(id), readLater: value }));
  }, []);

  /** „Später lesen“ umschalten (Taste s und Lesezeichen auf der Karte). */
  const toggleLater = useCallback(
    (entry: Entry) => {
      const next = !effectiveLater(entry);
      setEntryLater(entry.id, next);
      setReadLater(entry.id, next)
        .then(() => qc.invalidateQueries({ queryKey: keys.counts }))
        .catch((error: unknown) => {
          setEntryLater(entry.id, !next);
          setActionError(errorMessage(error));
        });
    },
    [effectiveLater, setEntryLater, qc],
  );

  // ---- Gesehen-Erkennung ------------------------------------------------------

  const [queue] = useState(() => new SeenQueue());
  const visibleOnce = useRef(new Set<number>());
  const elements = useRef(new Map<number, HTMLElement>());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const stateRef = useRef<{ items: Entry[]; overrides: Map<number, Override> }>({
    items,
    overrides,
  });
  useLayoutEffect(() => {
    stateRef.current = { items, overrides };
  }, [items, overrides]);

  const markSeenLocally = useCallback(
    (id: number) => {
      const entry = stateRef.current.items.find((e) => e.id === id);
      const current = stateRef.current.overrides.get(id)?.state ?? entry?.state;
      if (current !== 'unread') return;
      setEntryState(id, 'seen');
      queue.add(id);
    },
    [setEntryState, queue],
  );

  useEffect(() => {
    if (!trackSeen) return;
    // Oberkante unterhalb der fixierten Kopfzeile (Desktop und mobil je 56 px).
    const headerHeight = 56;
    const observer = new IntersectionObserver(
      (records) => {
        for (const record of records) {
          const target = record.target as HTMLElement;
          // Ausgehängte Karten (Neuladen, Umgruppieren) melden Position 0 – das ist kein Scrollen.
          if (!target.isConnected || record.boundingClientRect.height === 0 || !record.rootBounds)
            continue;
          const id = Number(target.dataset.entryId);
          if (record.isIntersecting) {
            visibleOnce.current.add(id);
          } else if (visibleOnce.current.has(id)) {
            const top = record.rootBounds.top;
            // Nur „oben herausgescrollt“ zählt, nicht unten.
            if (record.boundingClientRect.bottom <= top + 1) {
              markSeenLocally(id);
            }
          }
        }
      },
      { rootMargin: `-${headerHeight}px 0px 0px 0px`, threshold: 0 },
    );
    observerRef.current = observer;
    elements.current.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [trackSeen, markSeenLocally]);

  useEffect(() => {
    const onHide = () => void queue.flush(true);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      void queue.flush(true);
    };
  }, [queue]);

  const registerCard = useCallback((id: number, el: HTMLElement | null) => {
    const previous = elements.current.get(id);
    if (previous && previous !== el) observerRef.current?.unobserve(previous);
    if (el) {
      elements.current.set(id, el);
      observerRef.current?.observe(el);
    } else if (previous) {
      elements.current.delete(id);
    }
  }, []);

  // ---- Nachladen ----------------------------------------------------------------

  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([record]) => {
        if (record?.isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '800px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // ---- Aktionen -----------------------------------------------------------------

  const refresh = useCallback(async () => {
    await queue.flush();
    setOverrides(new Map());
    visibleOnce.current.clear();
    setSelected(-1);
    window.scrollTo({ top: 0 });
    await qc.resetQueries({ queryKey });
    void qc.invalidateQueries({ queryKey: keys.counts });
  }, [qc, queryKey, queue]);

  const changeViewMode = useCallback(
    (next: ViewMode) => {
      setViewMode(next);
      updateSettings.mutate({ viewMode: next });
    },
    [updateSettings],
  );
  const changeGrouping = useCallback(
    (next: Grouping) => {
      setGrouping(next);
      updateSettings.mutate({ grouping: next });
    },
    [updateSettings],
  );

  const markAll = async (category?: Category) => {
    const count = category
      ? (counts.data?.byCategory[category.id] ?? 0)
      : (counts.data?.unread ?? 0);
    const ok = await confirm({
      title: category
        ? `Kategorie „${category.name}“ als gelesen markieren?`
        : 'Alle als gelesen markieren?',
      message: (
        <>
          {count === 1 ? 'Ein ungelesener Eintrag wird' : `${count} ungelesene Einträge werden`} als
          gelesen markiert. Später eingetroffene Einträge bleiben ungelesen.
        </>
      ),
      confirmLabel: 'Als gelesen markieren',
    });
    if (!ok) return;
    setActionError(null);
    try {
      await markAllRead(snapshotId, category?.id);
      await refresh();
    } catch (error) {
      setActionError(errorMessage(error));
    }
  };

  const openAt = useCallback(
    (index: number) => {
      const entry = displayOrder[index];
      if (!entry) return;
      setSelected(index);
      setPopupId(entry.id);
    },
    [displayOrder],
  );

  const popupIndex = popupId === null ? -1 : displayOrder.findIndex((e) => e.id === popupId);
  const closePopup = () => {
    setPopupId(null);
    void qc.invalidateQueries({ queryKey: keys.counts });
  };
  // Nach dem Schließen (der Browser stellt den alten Fokus wieder her) auf den zuletzt gezeigten Eintrag setzen.
  const onPopupClosed = () => {
    const entry = displayOrder[selected];
    if (entry) elements.current.get(entry.id)?.focus({ preventScroll: true });
  };

  // ---- Tastatur -----------------------------------------------------------------

  useEffect(() => {
    if (selected < 0) return;
    const entry = displayOrder[selected];
    const el = entry && elements.current.get(entry.id);
    if (el) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      el.focus({ preventScroll: true });
    }
    if (selected >= displayOrder.length - 3 && hasNextPage && !isFetchingNextPage)
      void fetchNextPage();
  }, [selected, displayOrder, hasNextPage, isFetchingNextPage, fetchNextPage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (popupId !== null || isTypingTarget(e.target) || document.querySelector('dialog[open]'))
        return;
      const focusedId = Number((document.activeElement as HTMLElement | null)?.dataset?.entryId);
      const current =
        Number.isFinite(focusedId) && focusedId > 0
          ? displayOrder.findIndex((x) => x.id === focusedId)
          : selected;
      switch (e.key) {
        case 'j':
          e.preventDefault();
          setSelected(Math.min(displayOrder.length - 1, current + 1));
          break;
        case 'k':
          e.preventDefault();
          setSelected(Math.max(0, current - 1));
          break;
        case 'Enter':
        case 'o':
          if (current >= 0) {
            e.preventDefault();
            openAt(current);
          }
          break;
        case 's': {
          const entry = displayOrder[current];
          if (entry) {
            e.preventDefault();
            toggleLater(entry);
          }
          break;
        }
        case 'g':
          e.preventDefault();
          changeGrouping(grouping === 'date' ? 'category' : 'date');
          break;
        case 'l':
          e.preventDefault();
          changeViewMode(viewMode === 'list' ? 'tiles' : 'list');
          break;
        case 'r':
          e.preventDefault();
          void refresh();
          break;
        case '/':
          e.preventDefault();
          void navigate('/suche');
          break;
        case '?':
          e.preventDefault();
          setShowShortcuts(true);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    popupId,
    displayOrder,
    selected,
    openAt,
    grouping,
    viewMode,
    changeGrouping,
    changeViewMode,
    refresh,
    navigate,
    toggleLater,
  ]);

  // ---- Darstellung --------------------------------------------------------------

  const unreadCount = counts.data?.unread;
  const allSeen = items.every((e) => effectiveState(e) !== 'unread');
  const caughtUp = trackSeen && query.isSuccess && items.length > 0 && !hasNextPage && allSeen;
  // Alles durchgesehen: Markierungen sofort senden, damit der Zähler gleich stimmt.
  useEffect(() => {
    if (!caughtUp) return;
    void queue.flush().then(() => qc.invalidateQueries({ queryKey: keys.counts }));
  }, [caughtUp, queue, qc]);
  const containerClass =
    viewMode === 'tiles'
      ? 'grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-4'
      : 'flex flex-col gap-2.5';

  return (
    <section className="mx-auto max-w-6xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {props.title}
            {state === 'unread' && unreadCount !== undefined && (
              <span className="ml-2 align-middle text-base font-normal text-stone-500">
                {unreadCount} ungelesen
              </span>
            )}
          </h1>
          <p className="mt-1 hidden text-stone-600 sm:block dark:text-stone-400">
            {props.description}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Darstellung"
            shortcut="l"
            value={viewMode}
            onChange={changeViewMode}
            options={[
              { value: 'list', label: 'Liste' },
              { value: 'tiles', label: 'Kacheln' },
            ]}
          />
          <Segmented
            label="Gruppierung"
            shortcut="g"
            value={grouping}
            onChange={changeGrouping}
            options={[
              { value: 'date', label: 'Nach Datum' },
              { value: 'category', label: 'Nach Kategorie' },
            ]}
          />
          <Button
            size="sm"
            onClick={() => void refresh()}
            busy={query.isRefetching}
            title="Aktualisieren (r)"
          >
            Aktualisieren
          </Button>
          {allowMarkAll && items.length > 0 && (
            <Button size="sm" onClick={() => void markAll()}>
              Alle als gelesen
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowShortcuts(true)}
            aria-label="Tastaturkürzel"
            title="Tastaturkürzel (?)"
          >
            ?
          </Button>
        </div>
      </div>

      <ErrorText>{actionError}</ErrorText>
      {query.isPending && (
        <div className="flex justify-center py-16 text-stone-500">
          <Spinner />
        </div>
      )}
      {query.isError && (
        <LoadError message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      )}
      {query.isSuccess &&
        items.length === 0 &&
        (trackSeen ? (
          <AllCaughtUp onRefresh={() => void refresh()} busy={query.isRefetching} />
        ) : (
          <EmptyState title={props.emptyTitle}>{props.emptyText}</EmptyState>
        ))}

      <LayoutGroup>
        <div className="space-y-8">
          {groups.map((group) => (
            <div key={group.category?.id ?? 'alle'}>
              {group.category && (
                <motion.div layout="position" className="mb-3 flex items-center gap-2">
                  <span
                    className="size-3 rounded-full"
                    style={{ backgroundColor: group.category.color }}
                    aria-hidden="true"
                  />
                  <h2 className="font-semibold">{group.category.name}</h2>
                  <span className="text-sm text-stone-500">
                    {state === 'unread'
                      ? (counts.data?.byCategory[group.category.id] ?? group.items.length)
                      : group.items.length}
                  </span>
                  {allowMarkAll && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      onClick={() => void markAll(group.category!)}
                    >
                      Alle als gelesen
                    </Button>
                  )}
                </motion.div>
              )}
              <div className={containerClass}>
                {group.items.map((entry) => {
                  const index = displayOrder.indexOf(entry);
                  return (
                    <EntryCard
                      key={entry.id}
                      register={registerCard}
                      entry={entry}
                      mode={viewMode}
                      color={colorOf(entry.categoryId)}
                      dimmed={isDimmed(entry)}
                      readLater={effectiveLater(entry)}
                      selected={index === selected}
                      onOpen={() => openAt(index)}
                      onToggleReadLater={() => toggleLater(entry)}
                      colorOf={colorOf}
                    />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </LayoutGroup>

      <div ref={sentinel} aria-hidden="true" className="h-px" />
      {isFetchingNextPage && (
        <div className="flex justify-center py-6 text-stone-500">
          <Spinner />
        </div>
      )}
      {query.isSuccess && items.length > 0 && !hasNextPage && !trackSeen && (
        <p className="py-10 text-center text-sm text-stone-500">Ende der Liste</p>
      )}
      {/* Übersicht: Am Ende eine volle Bildschirmhöhe Platz, damit auch die letzten
          Einträge oben herausgescrollt (und damit gesehen) werden können. */}
      {trackSeen && query.isSuccess && items.length > 0 && !hasNextPage && (
        <div data-testid="listen-ende" className="min-h-dvh pt-10">
          <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top)+1.5rem)]">
            {allSeen ? (
              <AllCaughtUp onRefresh={() => void refresh()} busy={query.isRefetching} />
            ) : (
              <p className="text-center text-sm text-stone-500">
                Ende der Liste – weiterscrollen, um die letzten Einträge als gesehen zu markieren.
              </p>
            )}
          </div>
        </div>
      )}

      <EntryPopup
        entryId={popupId}
        hasPrev={popupIndex > 0}
        hasNext={popupIndex >= 0 && popupIndex < displayOrder.length - 1}
        onPrev={() => openAt(popupIndex - 1)}
        onNext={() => openAt(popupIndex + 1)}
        onClose={closePopup}
        onClosed={onPopupClosed}
        onStateChange={setEntryState}
        onReadLaterChange={setEntryLater}
      />
      <ShortcutsDialog open={showShortcuts} onClose={() => setShowShortcuts(false)} />
      {confirmElement}
    </section>
  );
}
