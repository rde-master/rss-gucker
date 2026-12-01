import type { Entry, ViewMode } from '@rss-gucker/shared';
import { motion } from 'motion/react';
import { useCallback, type KeyboardEvent } from 'react';
import { formatDateTime, formatRelative } from '../../lib/format';
import { FeedIcon } from './FeedIcon';

export interface EntryCardProps {
  entry: Entry;
  mode: ViewMode;
  color: string;
  /** Bildadresse aus dem eigenen Zwischenspeicher (ab Phase 4); null = Layout ohne Bild. */
  imageSrc: string | null;
  dimmed: boolean;
  selected: boolean;
  onOpen: () => void;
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

/** Eintrag in Listen- oder Kachelform, umrandet in der Farbe seiner Kategorie. */
export function EntryCard({
  entry,
  mode,
  color,
  imageSrc,
  dimmed,
  selected,
  onOpen,
  register,
}: EntryCardProps) {
  const id = entry.id;
  const ref = useCallback((el: HTMLElement | null) => register(id, el), [register, id]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    }
  };
  const base = `group relative cursor-pointer overflow-hidden rounded-xl border-2 bg-white text-left outline-none transition-[opacity,filter,box-shadow] duration-300 hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 focus-visible:ring-offset-stone-50 dark:bg-stone-900 dark:focus-visible:ring-offset-stone-950 ${
    dimmed ? 'opacity-45 grayscale' : ''
  } ${selected ? 'ring-2 ring-brand-500 ring-offset-2 ring-offset-stone-50 dark:ring-offset-stone-950' : ''}`;

  const header = (
    <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
      <FeedIcon title={entry.feedTitle} color={color} className="size-5 text-[10px]" />
      <span className="min-w-0 flex-1 truncate font-medium">{entry.feedTitle}</span>
      <Meta entry={entry} />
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
      role="button"
      aria-label={entry.title}
      onClick={onOpen}
      onKeyDown={onKey}
      className={base}
      style={{ borderColor: color }}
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
            <h2 className="font-semibold leading-snug">{entry.title}</h2>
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
              className="hidden size-24 shrink-0 rounded-lg object-cover sm:block"
            />
          )}
        </div>
      )}
    </motion.article>
  );
}
