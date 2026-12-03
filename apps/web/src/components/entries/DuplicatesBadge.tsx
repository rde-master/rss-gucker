import type { EntryDuplicate } from '@rss-gucker/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatDateTime, formatRelative } from '../../lib/format';
import { FeedIcon } from './FeedIcon';

const GAP = 6;
const MARGIN = 8;
const CLOSE_DELAY_MS = 150;

export function DuplicatesIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
    </svg>
  );
}

/** Enthält die sichtbare Zahl (Gesamtzahl der Feeds), wie es WCAG „Label in Name“ verlangt. */
const feedsLabel = (others: number) => `In ${others + 1} Feeds erschienen`;

/**
 * Hinweis auf denselben Beitrag (gleicher Titel) in anderen Feeds. Popup bei Hover und
 * Tastaturfokus, auf Touch-Geräten per Antippen. Liegt als Portal außerhalb der Karte, weil
 * diese ihren Inhalt abschneidet.
 */
export function DuplicatesBadge({
  duplicates,
  colorOf,
}: {
  duplicates: EntryDuplicate[];
  colorOf: (categoryId: number) => string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const pointerType = useRef<string>('');
  const tooltipId = useId();

  const show = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  }, []);
  const hideSoon = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  }, []);
  const hide = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    setOpen(false);
  }, []);

  // Unter dem Symbol, rechtsbündig; passt es unten nicht, darüber. Nie über den Rand hinaus.
  useLayoutEffect(() => {
    if (!open || !button.current || !popup.current) return;
    const anchor = button.current.getBoundingClientRect();
    const { width, height } = popup.current.getBoundingClientRect();
    const left = Math.min(
      Math.max(MARGIN, anchor.right - width),
      window.innerWidth - width - MARGIN,
    );
    const below = anchor.bottom + GAP;
    const top =
      below + height > window.innerHeight - MARGIN && anchor.top - GAP - height >= MARGIN
        ? anchor.top - GAP - height
        : below;
    setPos({ top, left });
  }, [open]);

  useEffect(() => {
    // Position berechnet der Layout-Effekt vor dem Zeichnen neu; ein alter Wert schadet nicht.
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!button.current?.contains(target) && !popup.current?.contains(target)) hide();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, hide]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const label = feedsLabel(duplicates.length);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
        onPointerLeave={(e) => e.pointerType === 'mouse' && hideSoon()}
        onPointerDown={(e) => (pointerType.current = e.pointerType)}
        // Nur Tastaturfokus öffnet; beim Antippen entscheidet der Klick.
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && show()}
        onBlur={hide}
        onClick={(e) => {
          // Nicht die Karte öffnen. Maus: Popup bleibt offen; Touch/Tastatur: umschalten.
          e.stopPropagation();
          if (pointerType.current === 'mouse') show();
          else setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          pointerType.current = 'keyboard';
          if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
        }}
        className="-my-1 inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-50 px-1.5 py-1 text-[11px] font-semibold text-sky-800 transition-colors hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-brand-500 dark:bg-sky-950 dark:text-sky-200 dark:hover:bg-sky-900"
      >
        <DuplicatesIcon className="size-3.5" />
        {duplicates.length + 1}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={popup}
              id={tooltipId}
              role="tooltip"
              initial={{ opacity: 0, y: -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.1 } }}
              transition={{ duration: 0.15 }}
              onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
              onPointerLeave={(e) => e.pointerType === 'mouse' && hideSoon()}
              // Klicks im Portal laufen in React zur Karte weiter und würden sie öffnen.
              onClick={(e) => e.stopPropagation()}
              className="fixed z-50 w-72 max-w-[calc(100vw-16px)] rounded-xl border border-stone-200 bg-white p-3 text-sm shadow-xl dark:border-stone-700 dark:bg-stone-900"
              style={pos ?? { top: 0, left: 0, visibility: 'hidden' }}
            >
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
                <DuplicatesIcon className="size-3.5" />
                Auch erschienen in
              </p>
              <ul className="space-y-1.5">
                {duplicates.map((d) => (
                  <li key={d.id} className="flex items-center gap-2">
                    <FeedIcon
                      title={d.feedTitle}
                      color={colorOf(d.categoryId)}
                      iconUrl={d.feedIconUrl}
                      className="size-5 text-[10px]"
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-stone-800 dark:text-stone-100">
                      {d.feedTitle}
                    </span>
                    <time
                      dateTime={d.publishedAt}
                      title={formatDateTime(d.publishedAt)}
                      className="shrink-0 text-xs text-stone-500 dark:text-stone-400"
                    >
                      {formatRelative(d.publishedAt)}
                    </time>
                  </li>
                ))}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
