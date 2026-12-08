import type { Entry, ViewMode } from '@rss-gucker/shared';
import { motion } from 'motion/react';
import { useCallback, useId, type CSSProperties, type KeyboardEvent } from 'react';
import { formatDateTime, formatRelative } from '../../lib/format';
import { AiBadge } from './AiBadge';
import { DuplicatesBadge } from './DuplicatesBadge';
import { FeedIcon } from './FeedIcon';

export interface EntryCardProps {
  entry: Entry;
  mode: ViewMode;
  color: string;
  dimmed: boolean;
  readLater: boolean;
  selected: boolean;
  onOpen: () => void;
  /** Lesezeichen auf der Karte; ohne Handler wird nur der Zustand angezeigt. */
  onToggleReadLater?: () => void;
  /** Farbe einer Kategorie (für die Feeds doppelter Beiträge). */
  colorOf?: (categoryId: number) => string;
  /** Meldet das DOM-Element an (Gesehen-Erkennung, Fokus); stabil halten. */
  register: (id: number, el: HTMLElement | null) => void;
}

function Meta({ entry }: { entry: Entry }) {
  const when = entry.publishedAt ?? entry.fetchedAt;
  return (
    <time dateTime={when} title={formatDateTime(when)} className="shrink-0">
      {formatRelative(when)}
    </time>
  );
}

export function BookmarkIcon({
  className,
  label,
  filled = true,
}: {
  className?: string;
  label?: string;
  filled?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
    </svg>
  );
}

const STRIPE_PX = 14;

/**
 * Rahmen in der Kategoriefarbe; erscheint der Beitrag in Feeds verschiedener Kategorien,
 * abwechselnd gestreift in allen Farben (Hintergrund-Trick, damit die Rundung erhalten bleibt).
 */
function borderStyle(colors: readonly string[]): CSSProperties {
  const unique = [...new Set(colors)];
  if (unique.length < 2) return { borderColor: unique[0] };
  const stops = unique.map((c, i) => `${c} ${i * STRIPE_PX}px ${(i + 1) * STRIPE_PX}px`).join(', ');
  return {
    borderColor: 'transparent',
    backgroundImage: `linear-gradient(var(--card-bg), var(--card-bg)), repeating-linear-gradient(135deg, ${stops})`,
    backgroundOrigin: 'border-box',
    backgroundClip: 'padding-box, border-box',
  };
}

/** Eintrag in Listen- oder Kachelform, umrandet in der Farbe seiner Kategorie. */
export function EntryCard({
  entry,
  mode,
  color,
  dimmed,
  readLater,
  selected,
  onOpen,
  onToggleReadLater,
  colorOf,
  register,
}: EntryCardProps) {
  const id = entry.id;
  const imageSrc = entry.imageUrl;
  const titleId = useId();
  const ref = useCallback((el: HTMLElement | null) => register(id, el), [register, id]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    }
  };
  const colors = [color, ...entry.duplicates.map((d) => (colorOf ? colorOf(d.categoryId) : color))];
  const base = `group relative cursor-pointer overflow-hidden rounded-xl border-2 bg-white [--card-bg:var(--color-white)] dark:[--card-bg:var(--color-stone-900)] text-left outline-none transition-[opacity,filter,box-shadow] duration-300 hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-stone-50 dark:bg-stone-900 dark:focus-visible:ring-offset-stone-950 ${
    dimmed ? 'opacity-45 grayscale' : ''
  } ${selected ? 'ring-2 ring-brand-500 ring-offset-2 ring-offset-stone-50 dark:ring-offset-stone-950' : ''}`;

  const header = (
    <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
      <FeedIcon
        title={entry.feedTitle}
        color={color}
        iconUrl={entry.feedIconUrl}
        className="size-5 text-[10px]"
      />
      <span className="min-w-0 flex-1 truncate font-medium">{entry.feedTitle}</span>
      {entry.filtered && (
        <span
          title="Durch eine Filterregel des Feeds ausgeblendet"
          className="shrink-0 rounded-md bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold text-stone-600 dark:bg-stone-800 dark:text-stone-300"
        >
          Gefiltert
        </span>
      )}
      {entry.aiRelevance !== null && <AiBadge relevance={entry.aiRelevance} />}
      {onToggleReadLater ? (
        <button
          type="button"
          aria-pressed={readLater}
          aria-label="Später lesen"
          title={readLater ? 'Vorgemerkt – erneut klicken zum Aufheben (s)' : 'Später lesen (s)'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleReadLater();
          }}
          // Enter/Leertaste nicht an die Karte weiterreichen (sonst öffnet das Popup).
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
          }}
          className={`-my-2 -mr-1 shrink-0 rounded-md p-2 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-brand-500 dark:hover:bg-stone-800 ${
            readLater
              ? 'text-brand-600 dark:text-brand-500'
              : 'text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
          }`}
        >
          <BookmarkIcon className="size-4" filled={readLater} />
        </button>
      ) : (
        readLater && (
          <BookmarkIcon
            className="size-4 shrink-0 text-brand-600 dark:text-brand-500"
            label="Später lesen"
          />
        )
      )}
      <Meta entry={entry} />
      {entry.duplicates.length > 0 && (
        <DuplicatesBadge duplicates={entry.duplicates} colorOf={colorOf ?? (() => color)} />
      )}
    </div>
  );

  return (
    <motion.article
      ref={ref}
      layout="position"
      layoutId={`entry-${entry.id}`}
      transition={{ type: 'spring', stiffness: 380, damping: 34 }}
      data-entry-id={entry.id}
      data-state={dimmed ? 'gedimmt' : 'normal'}
      tabIndex={0}
      aria-labelledby={titleId}
      onClick={onOpen}
      onKeyDown={onKey}
      className={base}
      style={borderStyle(colors)}
    >
      {mode === 'tiles' ? (
        <div className="flex h-full flex-col">
          {imageSrc ? (
            <img
              src={imageSrc}
              alt=""
              loading="lazy"
              className="aspect-video w-full object-cover"
            />
          ) : null}
          <div className="flex flex-1 flex-col gap-2 p-4">
            {header}
            <h2
              id={titleId}
              className={`font-semibold leading-snug ${imageSrc ? 'line-clamp-3' : 'line-clamp-4 text-lg'}`}
            >
              {entry.title}
            </h2>
            {entry.summaryText && (
              <p
                className={`text-sm text-stone-600 dark:text-stone-400 ${imageSrc ? 'line-clamp-2' : 'line-clamp-5'}`}
              >
                {entry.summaryText}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="flex gap-4 px-4 py-3">
          <div className="min-w-0 flex-1 space-y-1">
            {header}
            <h2 id={titleId} className="font-semibold leading-snug">
              {entry.title}
            </h2>
            {entry.summaryText && (
              <p className="line-clamp-2 text-sm text-stone-600 dark:text-stone-400">
                {entry.summaryText}
              </p>
            )}
          </div>
          {imageSrc && (
            <img
              src={imageSrc}
              alt=""
              loading="lazy"
              className="size-20 shrink-0 rounded-lg object-cover sm:size-24"
            />
          )}
        </div>
      )}
    </motion.article>
  );
}
