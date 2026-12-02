import type {
  EntryDetail,
  EntryPage,
  EntryState,
  EntryView,
  SearchResult,
} from '@rss-gucker/shared';
import { api } from './api';

export interface ListParams {
  /** Zustand der Liste; bei „Später lesen“ nicht gesetzt (dort gilt readLater). */
  state?: EntryState;
  readLater?: boolean;
  /** Nur durch Filterregeln ausgeblendete Einträge (Ansicht „Gefiltert“). */
  filtered?: boolean;
  sort: 'published' | 'seen' | 'read' | 'later';
  view: EntryView;
}

export const PAGE_SIZE = 60;

export function fetchEntryPage(params: ListParams, cursor: string | null): Promise<EntryPage> {
  const q = new URLSearchParams({ sort: params.sort, view: params.view, limit: String(PAGE_SIZE) });
  if (params.state) q.set('state', params.state);
  if (params.readLater !== undefined) q.set('readLater', String(params.readLater));
  if (params.filtered) q.set('filtered', 'true');
  if (cursor) q.set('cursor', cursor);
  return api<EntryPage>('GET', `/entries?${q.toString()}`);
}

export const fetchEntry = (id: number) => api<EntryDetail>('GET', `/entries/${id}`);
export const markRead = (id: number) => api<EntryDetail>('POST', `/entries/${id}/read`);
export const markUnread = (id: number) => api<EntryDetail>('POST', `/entries/${id}/unread`);
export const setReadLater = (id: number, value: boolean) =>
  api<EntryDetail>('POST', `/entries/${id}/read-later`, { value });
export const recordExternalOpen = (id: number) => api<void>('POST', `/entries/${id}/external`);
export const markAllRead = (maxId: number, categoryId?: number) =>
  api<{ updated: number }>('POST', '/entries/mark-all-read', {
    maxId,
    ...(categoryId ? { categoryId } : {}),
  });

/**
 * Sammelt „gesehen“-Markierungen und schickt sie gebündelt: spätestens nach
 * einer kurzen Pause, beim Verlassen der Seite (keepalive) oder auf Wunsch sofort.
 */
export class SeenQueue {
  private pending = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly delayMs = 1500) {}

  add(id: number): void {
    this.pending.add(id);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  async flush(keepalive = false): Promise<void> {
    clearTimeout(this.timer);
    if (this.pending.size === 0) return;
    const ids = [...this.pending];
    this.pending.clear();
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      try {
        await fetch('/api/entries/seen', {
          method: 'POST',
          credentials: 'same-origin',
          keepalive,
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'rss-gucker' },
          body: JSON.stringify({ ids: chunk }),
        });
      } catch {
        // Beim nächsten Durchlauf erneut versuchen.
        chunk.forEach((id) => this.pending.add(id));
      }
    }
  }
}

export interface SearchParams {
  q: string;
  categoryId?: number | undefined;
  feedId?: number | undefined;
  state?: 'unread' | 'seen' | 'read' | 'later' | undefined;
  sort: 'relevance' | 'date';
}

export const SEARCH_PAGE_SIZE = 30;

export function searchEntries(params: SearchParams, offset: number): Promise<SearchResult> {
  const q = new URLSearchParams({
    q: params.q,
    sort: params.sort,
    limit: String(SEARCH_PAGE_SIZE),
    offset: String(offset),
  });
  if (params.categoryId) q.set('categoryId', String(params.categoryId));
  if (params.feedId) q.set('feedId', String(params.feedId));
  if (params.state) q.set('state', params.state);
  return api<SearchResult>('GET', `/search?${q.toString()}`);
}
