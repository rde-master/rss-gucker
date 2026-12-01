import type { EntryDetail, EntryPage, EntryState, EntryView } from '@rss-gucker/shared';
import { api } from './api';

export interface ListParams {
  state: EntryState;
  sort: 'published' | 'seen' | 'read';
  view: EntryView;
}

export const PAGE_SIZE = 60;

export function fetchEntryPage(params: ListParams, cursor: string | null): Promise<EntryPage> {
  const q = new URLSearchParams({
    state: params.state,
    sort: params.sort,
    view: params.view,
    limit: String(PAGE_SIZE),
  });
  if (cursor) q.set('cursor', cursor);
  return api<EntryPage>('GET', `/entries?${q.toString()}`);
}

export const fetchEntry = (id: number) => api<EntryDetail>('GET', `/entries/${id}`);
export const markRead = (id: number) => api<EntryDetail>('POST', `/entries/${id}/read`);
export const markUnread = (id: number) => api<EntryDetail>('POST', `/entries/${id}/unread`);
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
