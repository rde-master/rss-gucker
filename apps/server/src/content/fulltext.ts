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

/**
 * Ganze Pfadsegmente bzw. Hostnamen-Teile von Einwilligungsseiten (z. B. nach Umleitung auf
 * `/sonstiges/zustimmung/auswahl.html` oder `consent.example.com`). Artikel-Slugs wie
 * `cookie-banner-vor-gericht.html` zählen bewusst nicht.
 */
const CONSENT_PARTS =
  /^(consent|cookie-?consent|zustimmung|einwilligung|cookies?|gdpr|dsgvo|privacy-?center)$/i;

function isConsentUrl(url: URL): boolean {
  const parts = [
    ...url.hostname.split('.'),
    ...url.pathname.split('/').map((part) => part.replace(/\.[a-z0-9]+$/i, '')),
  ];
  return parts.some((part) => CONSENT_PARTS.test(part));
}

/** Begriffe, die zusammen auf einen Einwilligungsdialog statt eines Artikels hindeuten. */
const CONSENT_CORE = ['cookie', 'consent', 'zustimm', 'einwillig'];
const CONSENT_TERMS = [
  ...CONSENT_CORE,
  'tracking',
  'akzeptieren',
  'accept',
  'privacy',
  'datenschutz',
  'widerruf',
  'revoke',
  'werbung',
  'advertising',
  'iframe',
];
/** Längere Texte gelten als echte Artikel, auch wenn sie von Cookies handeln. */
const CONSENT_MAX_CHARS = 4000;

/**
 * Erkennt Einwilligungsseiten („Cookies zustimmen“, Pur-Abo), die manche Verlage
 * ohne gesetzte Cookies statt des Artikels ausliefern (z. B. Golem).
 */
export function isConsentWall(pageUrl: string, text: string): boolean {
  try {
    if (isConsentUrl(new URL(pageUrl))) return true;
  } catch {
    /* ungültige Adresse: nur den Text prüfen */
  }
  if (text.length > CONSENT_MAX_CHARS) return false;
  const lower = text.toLowerCase();
  if (!CONSENT_CORE.some((t) => lower.includes(t))) return false;
  return CONSENT_TERMS.filter((t) => lower.includes(t)).length >= 5;
}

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
    const text = article?.textContent?.trim() ?? '';
    const textLength = text.length;
    // Einwilligungsseite: weder Text noch Bild übernehmen (das Bild wäre das Verlagslogo).
    if (isConsentWall(pageUrl, text)) return { textLength: 0 };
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
