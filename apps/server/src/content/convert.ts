import TurndownService from 'turndown';
import { htmlToText } from '../feeds/sanitize.js';

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
  emDelimiter: '*',
});
// Bilder und Medien gehören nicht in die Textfassung (Bilder nur aus dem eigenen Zwischenspeicher).
// Eigene Regel, weil remove() gegen die eingebaute Bildregel nicht greift.
turndown.addRule('ohneMedien', {
  filter: ['img', 'picture', 'video', 'audio', 'iframe', 'source'],
  replacement: () => '',
});

/** Markdown-Fassung aus bereinigtem HTML. */
export function htmlToMarkdown(html: string): string {
  return turndown
    .turndown(html)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Reiner Text (vollständig, nicht gekürzt). */
export function htmlToPlainText(html: string): string {
  return htmlToText(html);
}
