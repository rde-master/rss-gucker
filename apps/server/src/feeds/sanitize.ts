import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

// Ein gemeinsames, skriptloses DOM für Bereinigung und Textauszug.
const { window } = new JSDOM('<!doctype html><html><body></body></html>');
const purify = createDOMPurify(window as unknown as Parameters<typeof createDOMPurify>[0]);

let currentBase: string | undefined;

purify.addHook('afterSanitizeAttributes', (node) => {
  for (const attr of ['href', 'src'] as const) {
    const value = node.getAttribute(attr);
    if (!value) continue;
    try {
      const resolved = new URL(value, currentBase);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
        node.removeAttribute(attr);
      } else {
        node.setAttribute(attr, resolved.toString());
      }
    } catch {
      node.removeAttribute(attr);
    }
  }
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer nofollow');
  }
  node.removeAttribute('srcset');
});

const PURIFY_CONFIG = {
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'svg', 'math'],
  FORBID_ATTR: ['style', 'class', 'id'],
  ALLOW_DATA_ATTR: false,
};

/** Bereinigt fremdes HTML: keine Skripte, keine Stile, nur http(s)-Links (absolut). */
export function sanitizeHtml(html: string, baseUrl?: string): string {
  currentBase = baseUrl;
  try {
    return purify.sanitize(html, PURIFY_CONFIG);
  } finally {
    currentBase = undefined;
  }
}

/** Reiner Text aus (bereinigtem) HTML, Leerraum zusammengefasst. */
export function htmlToText(html: string): string {
  const doc = new window.DOMParser().parseFromString(
    `<!doctype html><body>${purify.sanitize(html, PURIFY_CONFIG)}</body>`,
    'text/html',
  );
  for (const el of doc.body.querySelectorAll('p, br, div, li, h1, h2, h3, h4, h5, h6, tr')) {
    el.append(' ');
  }
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Erstes Bild im HTML als absolute http(s)-Adresse. */
export function firstImage(html: string, baseUrl?: string): string | undefined {
  const doc = new window.DOMParser().parseFromString(html, 'text/html');
  for (const img of doc.querySelectorAll('img[src]')) {
    try {
      const url = new URL(img.getAttribute('src')!, baseUrl);
      if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
    } catch {
      /* ungültige Adresse überspringen */
    }
  }
  return undefined;
}

export function parseHtmlDocument(html: string): Document {
  return new window.DOMParser().parseFromString(html, 'text/html');
}
