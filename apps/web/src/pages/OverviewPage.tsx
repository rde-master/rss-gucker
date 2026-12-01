import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button, EmptyState, ErrorText, PageHeader, Spinner } from '../components/ui';
import { errorMessage } from '../lib/api';
import { formatDateTime, formatRelative } from '../lib/format';
import { fetchEntries, keys, useCategories } from '../lib/queries';

/** Phase 2: einfache Liste aller Einträge zur Kontrolle der Abrufe. */
export function OverviewPage() {
  const categories = useCategories();
  const entries = useInfiniteQuery({
    queryKey: keys.entries,
    queryFn: ({ pageParam }) => fetchEntries(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
  const colorOf = (categoryId: number) =>
    categories.data?.find((c) => c.id === categoryId)?.color ?? '#a8a29e';
  const items = entries.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <section className="mx-auto max-w-4xl">
      <PageHeader
        title="Übersicht"
        description="Vorläufige Kontrollliste aller abgerufenen Einträge, neueste zuerst."
        actions={
          <Button
            onClick={() => void entries.refetch()}
            busy={entries.isRefetching}
            variant="secondary"
          >
            Aktualisieren
          </Button>
        }
      />
      {entries.isPending && <Spinner />}
      {entries.isError && <ErrorText>{errorMessage(entries.error)}</ErrorText>}
      {entries.isSuccess && items.length === 0 && (
        <EmptyState title="Noch keine Einträge">
          Lege unter{' '}
          <Link
            to="/verwaltung/feeds"
            className="font-medium text-brand-700 underline dark:text-brand-500"
          >
            Verwaltung › Feeds
          </Link>{' '}
          deinen ersten Feed an.
        </EmptyState>
      )}
      <ul className="space-y-2">
        {items.map((entry) => (
          <li
            key={entry.id}
            className="rounded-lg border border-l-4 border-stone-200 bg-white px-4 py-3 dark:border-stone-800 dark:bg-stone-900"
            style={{ borderLeftColor: colorOf(entry.categoryId) }}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-stone-500 dark:text-stone-400">
              <span className="font-medium">{entry.feedTitle}</span>
              <time
                dateTime={entry.publishedAt ?? entry.fetchedAt}
                title={formatDateTime(entry.publishedAt ?? entry.fetchedAt)}
              >
                {formatRelative(entry.publishedAt ?? entry.fetchedAt)}
              </time>
            </div>
            <h2 className="mt-0.5 font-medium">
              {entry.link ? (
                <a
                  href={entry.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline"
                >
                  {entry.title}
                </a>
              ) : (
                entry.title
              )}
            </h2>
            {entry.summaryText && (
              <p className="mt-1 line-clamp-2 text-sm text-stone-600 dark:text-stone-400">
                {entry.summaryText}
              </p>
            )}
          </li>
        ))}
      </ul>
      {entries.hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button onClick={() => void entries.fetchNextPage()} busy={entries.isFetchingNextPage}>
            Mehr laden
          </Button>
        </div>
      )}
    </section>
  );
}
