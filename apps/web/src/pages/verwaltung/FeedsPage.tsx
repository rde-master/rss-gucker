import { useState } from 'react';
import type { Feed } from '@rss-gucker/shared';
import { useConfirm } from '../../components/ConfirmDialog';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorText,
  PageHeader,
  Spinner,
  LoadError,
} from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { formatDateTime, formatInterval, formatRelative } from '../../lib/format';
import { useCategories, useFeedMutations, useFeeds } from '../../lib/queries';
import { useNow } from '../../lib/useNow';
import { FeedIcon } from '../../components/entries/FeedIcon';
import { AddFeedDialog, EditFeedDialog } from './FeedDialogs';

const STALE_DAYS = 14;

/** Fehlerquote der letzten 7 Tage und Hinweis, wenn lange nichts Neues kam. */
function FeedHealthBadges({ feed }: { feed: Feed }) {
  const { runs7d, errors7d, lastNewEntryAt } = feed.health;
  const rate = runs7d ? errors7d / runs7d : 0;
  const now = useNow();
  const stale =
    !lastNewEntryAt || now - new Date(lastNewEntryAt).getTime() > STALE_DAYS * 86_400_000;
  return (
    <>
      {runs7d > 0 && errors7d > 0 && (
        <Badge
          tone={rate >= 0.2 ? 'red' : 'amber'}
          title={`${errors7d} von ${runs7d} Abrufen in 7 Tagen fehlgeschlagen`}
        >
          {Math.round(rate * 100)} % Fehler (7 Tage)
        </Badge>
      )}
      {stale && !feed.paused && (
        <Badge
          tone="amber"
          title={
            lastNewEntryAt ? `Letzter neuer Eintrag ${formatDateTime(lastNewEntryAt)}` : undefined
          }
        >
          {lastNewEntryAt
            ? `Seit ${formatRelative(lastNewEntryAt).replace('vor ', '')} nichts Neues`
            : 'Noch keine Einträge'}
        </Badge>
      )}
    </>
  );
}

function FeedStatus({ feed }: { feed: Feed }) {
  if (feed.paused) return <Badge tone="neutral">Pausiert</Badge>;
  if (feed.errorCount > 0) {
    return (
      <Badge tone="red" title={feed.lastError ?? undefined}>
        Fehler{feed.errorCount > 1 ? ` (${feed.errorCount}×)` : ''}
      </Badge>
    );
  }
  return <Badge tone="green">OK</Badge>;
}

export function FeedsPage() {
  const feeds = useFeeds();
  const categories = useCategories();
  const { refresh, update, remove } = useFeedMutations();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Feed | null>(null);
  const [confirmElement, confirm] = useConfirm();
  const [actionError, setActionError] = useState<string | null>(null);

  const cats = categories.data ?? [];
  const byCategory = cats
    .map((c) => ({ category: c, feeds: (feeds.data ?? []).filter((f) => f.categoryId === c.id) }))
    .filter((g) => g.feeds.length > 0);

  const onError = (e: unknown) => setActionError(errorMessage(e));

  const del = async (feed: Feed) => {
    const ok = await confirm({
      title: 'Feed löschen?',
      message: (
        <>
          „{feed.title}“ wird mit allen {feed.entryCount} Einträgen gelöscht. Das lässt sich nicht
          rückgängig machen.
        </>
      ),
      confirmLabel: 'Löschen',
      danger: true,
    });
    if (ok) remove.mutate(feed.id, { onError });
  };

  return (
    <section>
      <PageHeader
        title="Feeds"
        description="Abonnierte Feeds, ihr Abrufstatus und ihre Einstellungen."
        actions={
          <Button variant="primary" onClick={() => setAdding(true)} disabled={cats.length === 0}>
            Feed hinzufügen
          </Button>
        }
      />
      <div className="space-y-4">
        <ErrorText>{actionError}</ErrorText>
        {(feeds.isPending || categories.isPending) && <Spinner />}
        {feeds.isError && (
          <LoadError message={errorMessage(feeds.error)} onRetry={() => void feeds.refetch()} />
        )}
        {feeds.isSuccess && cats.length === 0 && (
          <EmptyState title="Keine Kategorie vorhanden">
            Lege zuerst unter „Kategorien“ eine Kategorie an.
          </EmptyState>
        )}
        {feeds.isSuccess && feeds.data.length === 0 && cats.length > 0 && (
          <EmptyState title="Noch keine Feeds">
            Füge mit „Feed hinzufügen“ deinen ersten Feed hinzu.
          </EmptyState>
        )}

        {byCategory.map(({ category, feeds: list }) => (
          <Card key={category.id} className="overflow-hidden">
            <h2 className="flex items-center gap-2 border-b border-stone-200 px-4 py-2.5 text-sm font-semibold dark:border-stone-800">
              <span
                className="size-3 rounded-full"
                style={{ backgroundColor: category.color }}
                aria-hidden="true"
              />
              {category.name}
              <span className="font-normal text-stone-500">· {list.length}</span>
            </h2>
            <ul className="divide-y divide-stone-200 dark:divide-stone-800">
              {list.map((feed) => (
                <li
                  key={feed.id}
                  className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FeedIcon
                        title={feed.title}
                        color={category.color}
                        iconUrl={feed.iconUrl}
                        className="size-5 text-[10px]"
                      />
                      <span className="font-medium">{feed.title}</span>
                      <FeedStatus feed={feed} />
                      <FeedHealthBadges feed={feed} />
                    </div>
                    <p className="truncate text-xs text-stone-500 dark:text-stone-400">
                      {feed.url}
                    </p>
                    <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                      {feed.entryCount} Einträge
                      {feed.filters.length > 0 &&
                        ` (${feed.filters.length} ${feed.filters.length === 1 ? 'Filterregel' : 'Filterregeln'}, ${feed.filteredCount} gefiltert)`}{' '}
                      · alle {formatInterval(feed.effectiveIntervalMinutes)}
                      {feed.intervalMinutes === null && ' (Standard)'} · zuletzt erfolgreich{' '}
                      <span title={formatDateTime(feed.lastSuccessAt)}>
                        {formatRelative(feed.lastSuccessAt)}
                      </span>
                      {!feed.paused && feed.nextFetchAt && (
                        <>
                          {' '}
                          · nächster Abruf{' '}
                          <span title={formatDateTime(feed.nextFetchAt)}>
                            {formatRelative(feed.nextFetchAt)}
                          </span>
                        </>
                      )}
                    </p>
                    {feed.errorCount > 0 && feed.lastError && (
                      <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                        {feed.lastError}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      onClick={() => refresh.mutate(feed.id, { onError })}
                      busy={refresh.isPending && refresh.variables === feed.id}
                    >
                      Jetzt abrufen
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        update.mutate({ id: feed.id, paused: !feed.paused }, { onError })
                      }
                    >
                      {feed.paused ? 'Fortsetzen' : 'Pausieren'}
                    </Button>
                    <Button size="sm" onClick={() => setEditing(feed)}>
                      Bearbeiten
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void del(feed)}>
                      Löschen
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      <AddFeedDialog open={adding} onClose={() => setAdding(false)} categories={cats} />
      <EditFeedDialog feed={editing} onClose={() => setEditing(null)} categories={cats} />
      {confirmElement}
    </section>
  );
}
