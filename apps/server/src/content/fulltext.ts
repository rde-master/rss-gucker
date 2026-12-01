import { Readability } from '@mozilla/readability';
import { JSDOM, VirtualConsole } from 'jsdom';
import { sanitizeHtml } from '../feeds/sanitize.js';

export interface ExtractedArticle {
  /** Bereinigtes HTML des Artikels; undefined, wenn kein brauchbarer Artikel gefunden wurde. */
  html?: string;
  textLength: number;
  /** og:image bzw. twitter:image der Seite (absolute Adresse). */
  ogImage?: string;
}

/** Mindestlänge, ab der ein Volltext als brauchbar gilt (sonst bleibt der Anriss). */
export const MIN_ARTICLE_CHARS = 250;

function metaImage(doc: Document, baseUrl: string): string | undefined {
  const selectors = [
    'meta[property="og:image:secure_url"]',
    'meta[property="og:image"]',
    'meta[name="og:image"]',
    'meta[name="twitter:image"]',
    'meta[property="twitter:image"]',
  ];
  for (const selector of selectors) {
    const content = doc.querySelector(selector)?.getAttribute('content');
    if (!content) continue;
    try {
      const url = new URL(content, baseUrl);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
    } catch {
      /* ungültig */
    }
  }
  return undefined;
}

/**
 * Lädt den Artikel mit Mozilla Readability aus einer HTML-Seite. jsdom läuft ohne
 * Skripte und ohne Nachladen externer Ressourcen.
 */
export function extractArticle(html: string, pageUrl: string): ExtractedArticle {
  const virtualConsole = new VirtualConsole(); // Meldungen der Seite verwerfen
  const dom = new JSDOM(html, { url: pageUrl, virtualConsole });
  try {
    const doc = dom.window.document;
    const ogImage = metaImage(doc, pageUrl);
    const article = new Readability(doc, { charThreshold: MIN_ARTICLE_CHARS }).parse();
    const textLength = article?.textContent?.trim().length ?? 0;
    if (!article?.content || textLength < MIN_ARTICLE_CHARS) {
      return { textLength, ...(ogImage ? { ogImage } : {}) };
    }
    return {
      html: sanitizeHtml(article.content, pageUrl),
      textLength,
      ...(ogImage ? { ogImage } : {}),
    };
  } finally {
    dom.window.close();
  }
}
