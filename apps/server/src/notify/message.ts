import type { NotificationReason } from '@rss-gucker/shared';
import { parseKeywords } from '@rss-gucker/shared';
import type { PushoverMessage } from './pushover.js';

export interface Hit {
  entryId: number;
  title: string;
  link: string | null;
  feedTitle: string;
  reason: NotificationReason;
}

const MAX_LINES = 10;

/** Baut eine Nachricht aus allen Treffern eines Laufs. */
export function buildMessage(hits: Hit[], publicUrl: string | undefined): PushoverMessage {
  if (hits.length === 1) {
    const hit = hits[0]!;
    return {
      title: hit.feedTitle,
      message: hit.title,
      ...(hit.link
        ? { url: hit.link, urlTitle: 'Artikel öffnen' }
        : publicUrl
          ? { url: publicUrl, urlTitle: 'RSS Gucker öffnen' }
          : {}),
    };
  }
  const lines = hits.slice(0, MAX_LINES).map((h) => `• ${h.title} (${h.feedTitle})`);
  if (hits.length > MAX_LINES) lines.push(`… und ${hits.length - MAX_LINES} weitere`);
  return {
    title: `${hits.length} neue Treffer`,
    message: lines.join('\n'),
    ...(publicUrl ? { url: publicUrl, urlTitle: 'RSS Gucker öffnen' } : {}),
  };
}

/** Prüft, ob einer der Begriffe im Text vorkommt (ohne Groß-/Kleinschreibung). */
export function matchesKeywords(text: string, keywordText: string): boolean {
  const keywords = parseKeywords(keywordText);
  if (keywords.length === 0) return false;
  const haystack = text.toLowerCase();
  return keywords.some((k) => haystack.includes(k));
}
