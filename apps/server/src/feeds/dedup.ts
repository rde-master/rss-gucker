import { sha256 } from '../lib/crypto.js';

/**
 * Schlüssel für die Dublettenerkennung: GUID, ersatzweise Link und Titel.
 * Derselbe Hash dient später als Kennzeichen gelöschter Einträge.
 */
export function dedupHash(item: { guid?: string; link?: string; title: string }): string {
  const guid = item.guid?.trim();
  if (guid) return sha256(`guid:${guid}`);
  return sha256(`link-title:${item.link?.trim() ?? ''}\n${item.title.trim()}`);
}
