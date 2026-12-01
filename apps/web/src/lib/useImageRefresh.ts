import type { Entry, EntryImage, EntryPage } from '@rss-gucker/shared';
import { useQuery, useQueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { api } from './api';

const INTERVAL_MS = 5_000;
const MAX_IDS = 200;

export const fetchEntryImages = (ids: number[]) =>
  api<{ items: EntryImage[] }>('GET', `/entries/images?ids=${ids.join(',')}`);

/**
 * Die Eintragsliste bleibt bis zum Neuladen stehen. Bilder, die der Server erst
 * nach dem Laden zwischenspeichert, werden hier nachgeholt und an Ort und Stelle
 * eingesetzt – ohne die Reihenfolge zu ändern.
 */
export function useImageRefresh(items: Entry[], listKey: QueryKey): void {
  const qc = useQueryClient();
  const ids = useMemo(
    () =>
      items
        .filter((e) => e.imagePending)
        .slice(0, MAX_IDS)
        .map((e) => e.id),
    [items],
  );
  const idKey = ids.join(',');

  const images = useQuery({
    queryKey: ['entry-images', idKey],
    queryFn: () => fetchEntryImages(ids),
    enabled: ids.length > 0,
    refetchInterval: INTERVAL_MS,
    refetchIntervalInBackground: false,
    gcTime: 0,
  });

  useEffect(() => {
    const updates = new Map(images.data?.items.map((i) => [i.id, i]));
    if (updates.size === 0) return;
    qc.setQueryData<InfiniteData<EntryPage>>(listKey, (data) => {
      if (!data) return data;
      let changed = false;
      const pages = data.pages.map((page) => ({
        ...page,
        items: page.items.map((entry) => {
          const u = updates.get(entry.id);
          if (!u || (u.imageUrl === entry.imageUrl && u.imagePending === entry.imagePending)) {
            return entry;
          }
          changed = true;
          return { ...entry, imageUrl: u.imageUrl, imagePending: u.imagePending };
        }),
      }));
      return changed ? { ...data, pages } : data;
    });
  }, [images.data, qc, listKey]);
}
