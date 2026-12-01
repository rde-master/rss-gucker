import type { EntryDetail, EntryState } from '@rss-gucker/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { errorMessage } from '../../lib/api';
import {
  fetchEntry,
  markRead,
  markUnread,
  recordExternalOpen,
  setReadLater,
} from '../../lib/entries';
import { formatDateTime } from '../../lib/format';
import { keys } from '../../lib/queries';
import { Button, ErrorText, Spinner } from '../ui';
import { AiBadge } from './AiBadge';
import { BookmarkIcon } from './EntryCard';

/** Entfernt eingebettete Medien: angezeigt wird nur das Eintragsbild aus dem eigenen Zwischenspeicher. */
function prepareHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc
    .querySelectorAll('img, picture, video, audio, source, iframe, object, embed')
    .forEach((el) => el.remove());
  return doc.body.innerHTML;
}

export interface EntryPopupProps {
  entryId: number | null;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  /** Nach dem tatsächlichen Schließen des Dialogs (Fokus kann gesetzt werden). */
  onClosed?: () => void;
  onStateChange: (id: number, state: EntryState) => void;
  onReadLaterChange?: (id: number, value: boolean) => void;
}

function ChevronIcon({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path
        d={dir === 'left' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function EntryPopup({
  entryId,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onClosed,
  onStateChange,
  onReadLaterChange,
}: EntryPopupProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const qc = useQueryClient();
  const open = entryId !== null;
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  }, [onClosed]);

  const detail = useQuery({
    queryKey: ['entry', entryId],
    queryFn: () => fetchEntry(entryId!),
    enabled: open,
  });

  const read = useMutation({
    mutationFn: markRead,
    onSuccess: (entry) => {
      qc.setQueryData(['entry', entry.id], entry);
      onStateChange(entry.id, 'read');
    },
  });
  const unread = useMutation({
    mutationFn: markUnread,
    onSuccess: (entry) => {
      qc.setQueryData(['entry', entry.id], entry);
      onStateChange(entry.id, 'unread');
    },
  });

  const later = useMutation({
    mutationFn: ({ id, value }: { id: number; value: boolean }) => setReadLater(id, value),
    onSuccess: (entry) => {
      qc.setQueryData(['entry', entry.id], entry);
      onReadLaterChange?.(entry.id, entry.readLater);
      void qc.invalidateQueries({ queryKey: keys.counts });
    },
  });

  // Öffnen eines Eintrags setzt ihn auf „gelesen“.
  const readMutate = read.mutate;
  useEffect(() => {
    if (entryId !== null) readMutate(entryId);
  }, [entryId, readMutate]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) {
      dialog.close();
      onClosedRef.current?.();
    }
  }, [open]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [entryId]);

  const entry: EntryDetail | undefined = detail.data;
  const rawHtml = entry?.html ?? null;
  const html = useMemo(() => (rawHtml ? prepareHtml(rawHtml) : null), [rawHtml]);

  const openExternal = () => {
    if (!entry?.link) return;
    window.open(entry.link, '_blank', 'noopener,noreferrer');
    void recordExternalOpen(entry.id);
  };

  // Richtung des letzten Wechsels für die Einblendung (Wischen bzw. Pfeiltasten).
  const [direction, setDirection] = useState<-1 | 0 | 1>(0);
  const goPrev = () => {
    if (!hasPrev) return;
    setDirection(-1);
    onPrev();
  };
  const goNext = () => {
    if (!hasNext) return;
    setDirection(1);
    onNext();
  };

  // Wischen nach links/rechts blättert (Touch, v. a. in der PWA).
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = t ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current;
    const t = e.changedTouches[0];
    touch.current = null;
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy) || Date.now() - start.t > 800) return;
    if (dx < 0) goNext();
    else goPrev();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowLeft' && hasPrev) {
      e.preventDefault();
      goPrev();
    } else if (e.key === 'ArrowRight' && hasNext) {
      e.preventDefault();
      goNext();
    } else if (e.key === 'v') {
      e.preventDefault();
      openExternal();
    } else if (e.key === 'u' && entry) {
      e.preventDefault();
      unread.mutate(entry.id);
    } else if (e.key === 's' && entry) {
      e.preventDefault();
      later.mutate({ id: entry.id, value: !entry.readLater });
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // Klick auf den Hintergrund
      }}
      className="m-0 h-dvh max-h-dvh w-full max-w-none overflow-visible bg-transparent p-0 sm:m-auto sm:h-auto sm:max-h-[min(92dvh,56rem)] sm:w-[calc(100%-1.5rem)] sm:max-w-3xl text-stone-900 backdrop:bg-stone-950/60 backdrop:backdrop-blur-sm dark:text-stone-100"
    >
      {open && (
        <motion.div
          key={entryId}
          initial={
            direction ? { opacity: 0, x: direction * 48 } : { opacity: 0, scale: 0.97, y: 8 }
          }
          animate={{ opacity: 1, scale: 1, y: 0, x: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          className="relative flex h-full flex-col overflow-hidden bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:h-auto sm:max-h-[min(92dvh,56rem)] sm:rounded-2xl sm:border sm:pt-0 sm:pb-0 dark:bg-stone-900"
          style={{ borderColor: entry?.categoryColor ?? 'transparent', borderWidth: 2 }}
        >
          <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto">
            {detail.isPending && (
              <div className="flex h-60 items-center justify-center text-stone-500">
                <Spinner />
              </div>
            )}
            {detail.isError && (
              <div className="p-6">
                <ErrorText>{errorMessage(detail.error)}</ErrorText>
              </div>
            )}
            {entry?.imageUrl && (
              <img
                src={entry.imageUrl}
                alt=""
                className="max-h-80 w-full bg-stone-100 object-cover dark:bg-stone-800"
              />
            )}
            {entry && (
              <article className="px-6 pt-6 pb-8 sm:px-10">
                <h2
                  id={titleId}
                  className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl"
                >
                  {entry.title}
                </h2>
                <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-500 dark:text-stone-400">
                  <div className="flex gap-1">
                    <dt className="sr-only">Quelle</dt>
                    <dd className="font-medium text-stone-700 dark:text-stone-300">
                      {entry.feedTitle}
                    </dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="sr-only">Datum</dt>
                    <dd>{formatDateTime(entry.publishedAt ?? entry.fetchedAt)}</dd>
                  </div>
                  {entry.author && (
                    <div className="flex gap-1">
                      <dt>von</dt>
                      <dd>{entry.author}</dd>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    <dt className="sr-only">Kategorie</dt>
                    <dd className="flex items-center gap-1.5">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: entry.categoryColor }}
                        aria-hidden="true"
                      />
                      {entry.categoryName}
                    </dd>
                  </div>
                </dl>
                {entry.ai && (
                  <section
                    aria-label="KI-Ergebnis"
                    className="mt-5 rounded-xl border border-violet-200 bg-violet-50/70 p-4 dark:border-violet-900 dark:bg-violet-950/30"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-violet-900 dark:text-violet-200">
                        KI-Zusammenfassung
                      </h3>
                      <AiBadge relevance={entry.ai.relevance} />
                      <span className="ml-auto text-xs text-stone-500">
                        {entry.ai.model} · {formatDateTime(entry.ai.updatedAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-stone-800 dark:text-stone-200">
                      {entry.ai.summary}
                    </p>
                    {entry.ai.tags.length > 0 && (
                      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Schlagwörter">
                        {entry.ai.tags.map((tag) => (
                          <li
                            key={tag}
                            className="rounded-full bg-white px-2 py-0.5 text-xs text-violet-800 ring-1 ring-violet-200 dark:bg-stone-900 dark:text-violet-300 dark:ring-violet-900"
                          >
                            {tag}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                )}
                {entry.fulltextStatus === 'fallback' && entry.link && (
                  <p className="mt-4 rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-600 dark:bg-stone-800 dark:text-stone-400">
                    Nur der Anriss aus dem Feed – den vollständigen Artikel gibt es über „Extern
                    lesen“.
                  </p>
                )}
                {entry.fulltextStatus === 'pending' && (
                  <p className="mt-4 text-sm text-stone-500">
                    Der vollständige Text wird gerade geladen …
                  </p>
                )}
                {html ? (
                  <div className="entry-content mt-6" dangerouslySetInnerHTML={{ __html: html }} />
                ) : (
                  <p className="mt-6 text-stone-600 dark:text-stone-400">
                    Zu diesem Eintrag liefert der Feed keinen Text.
                    {entry.link && ' Den vollständigen Artikel gibt es über „Extern lesen“.'}
                  </p>
                )}
              </article>
            )}
          </div>

          <div className="flex items-start gap-1 border-t border-stone-200 bg-stone-50/80 px-4 py-3 dark:border-stone-800 dark:bg-stone-950/50">
            <Button
              size="sm"
              variant="ghost"
              onClick={goPrev}
              disabled={!hasPrev}
              aria-label="Vorheriger Eintrag"
              title="Vorheriger Eintrag (←)"
            >
              <ChevronIcon dir="left" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={goNext}
              disabled={!hasNext}
              aria-label="Nächster Eintrag"
              title="Nächster Eintrag (→)"
            >
              <ChevronIcon dir="right" />
            </Button>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {entry && (
                <Button
                  size="sm"
                  onClick={() => later.mutate({ id: entry.id, value: !entry.readLater })}
                  busy={later.isPending}
                  aria-pressed={entry.readLater}
                  title="Später lesen (s)"
                >
                  <BookmarkIcon className="size-4" filled={entry.readLater} />
                  <span className="sr-only sm:not-sr-only">
                    {entry.readLater ? 'Vorgemerkt' : 'Später lesen'}
                  </span>
                </Button>
              )}
              {entry?.state !== 'unread' && (
                <Button
                  size="sm"
                  onClick={() => entry && unread.mutate(entry.id)}
                  busy={unread.isPending}
                  title="Als ungelesen markieren (u)"
                  aria-label="Als ungelesen markieren"
                >
                  <span className="sm:hidden">Ungelesen</span>
                  <span className="hidden sm:inline">Als ungelesen markieren</span>
                </Button>
              )}
              {entry?.state === 'unread' && (
                <span className="text-xs text-stone-500">Als ungelesen markiert</span>
              )}
              <Button
                size="sm"
                variant="primary"
                onClick={openExternal}
                disabled={!entry?.link}
                title="Extern lesen (v)"
              >
                Extern lesen
              </Button>
              <Button size="sm" onClick={onClose} title="Schließen (Esc)">
                Schließen
              </Button>
            </div>
          </div>
        </motion.div>
      )}
    </dialog>
  );
}
