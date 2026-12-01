import { parseFeed } from 'feedsmith';
import { dedupHash } from './dedup.js';
import { firstImage, htmlToText, sanitizeHtml } from './sanitize.js';

export type FeedFormat = 'rss' | 'atom' | 'rdf' | 'json';

export interface ParsedItem {
  guid?: string;
  link?: string;
  title: string;
  author?: string;
  publishedAt?: Date;
  /** Bereinigtes HTML (Inhalt, ersatzweise Anriss). */
  html?: string;
  text?: string;
  imageUrl?: string;
}

export interface ParsedFeed {
  format: FeedFormat;
  title: string;
  siteUrl?: string;
  description?: string;
  items: ParsedItem[];
}

export class FeedParseError extends Error {
  constructor(message = 'Kein gültiger RSS-, Atom- oder JSON-Feed') {
    super(message);
    this.name = 'FeedParseError';
  }
}

/** Höchstzahl der Einträge, die aus einem Abruf übernommen werden. */
export const MAX_ITEMS_PER_FETCH = 500;
const MAX_TEXT_LENGTH = 2000;

// feedsmith liefert je Format unterschiedliche Strukturen; hier nur lesend und defensiv.
type Loose = Record<string, unknown>;

function obj(value: unknown): Loose | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Loose) : undefined;
}

function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

function str(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number') return String(value);
  const o = obj(value);
  if (o) return str(o.value ?? o.name ?? o.href ?? o.url);
  return undefined;
}

function date(...values: unknown[]): Date | undefined {
  for (const value of values) {
    const s = str(value);
    if (!s) continue;
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return undefined;
}

function absolute(url: string | undefined, base: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const resolved = new URL(url, base);
    return resolved.protocol === 'http:' || resolved.protocol === 'https:'
      ? resolved.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function plainTitle(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return /[<&]/.test(value) ? htmlToText(value) || undefined : value;
}

function atomLink(links: unknown): string | undefined {
  const list = arr(links)
    .map(obj)
    .filter((l): l is Loose => !!l);
  const alt = list.find((l) => !l.rel || l.rel === 'alternate') ?? list[0];
  return str(alt?.href);
}

function mediaImage(item: Loose): string | undefined {
  const media = obj(item.media);
  if (media) {
    for (const thumb of arr(media.thumbnails)) {
      const url = str(obj(thumb)?.url);
      if (url) return url;
    }
    for (const content of arr(media.contents)) {
      const c = obj(content);
      const type = str(c?.type) ?? '';
      if (c && (str(c.medium) === 'image' || type.startsWith('image/'))) return str(c.url);
    }
    for (const group of arr(media.groups)) {
      const found = mediaImage({ media: group });
      if (found) return found;
    }
  }
  for (const enclosure of arr(item.enclosures ?? item.enclosure)) {
    const e = obj(enclosure);
    if (e && (str(e.type) ?? '').startsWith('image/')) return str(e.url);
  }
  return undefined;
}

/** Während eines Parse-Laufs: Einträge mit diesem Hash überspringen (schon bekannt). */
let skipKnown: ((hash: string) => boolean) | undefined;

function finishItem(
  raw: {
    guid?: string;
    link?: string;
    title?: string;
    author?: string;
    publishedAt?: Date;
    html?: string;
    imageUrl?: string;
  },
  base: string | undefined,
): ParsedItem | null {
  const link = absolute(raw.link, base);
  if (skipKnown) {
    // Bekannte Einträge vor der teuren Bereinigung aussortieren. Ohne GUID und
    // ohne Titel hängt der Hash vom Text ab – solche Einträge werden normal verarbeitet.
    const rawTitle = raw.guid ? undefined : plainTitle(raw.title);
    if (raw.guid?.trim() || rawTitle) {
      const hash = dedupHash({ guid: raw.guid, link, title: rawTitle ?? '' } as {
        guid?: string;
        link?: string;
        title: string;
      });
      if (skipKnown(hash)) return null;
    }
  }
  const html = raw.html ? sanitizeHtml(raw.html, link ?? base) : undefined;
  const text = html ? htmlToText(html).slice(0, MAX_TEXT_LENGTH) : undefined;
  const title =
    plainTitle(raw.title) ??
    (text ? `${text.slice(0, 80)}${text.length > 80 ? '…' : ''}` : '(ohne Titel)');
  const imageUrl =
    absolute(raw.imageUrl, link ?? base) ?? (html ? firstImage(html, link ?? base) : undefined);
  return {
    ...(raw.guid ? { guid: raw.guid } : {}),
    ...(link ? { link } : {}),
    title,
    ...(raw.author ? { author: raw.author } : {}),
    ...(raw.publishedAt ? { publishedAt: raw.publishedAt } : {}),
    ...(html ? { html } : {}),
    ...(text ? { text } : {}),
    ...(imageUrl ? { imageUrl } : {}),
  };
}

function authorOf(item: Loose): string | undefined {
  const dc = obj(item.dc);
  const candidates = [...arr(item.authors), item.author, ...arr(dc?.creators), dc?.creator];
  for (const candidate of candidates) {
    const name = str(candidate);
    if (name) return name;
  }
  return undefined;
}

/** GUID als Link nur, wenn sie ein Permalink und eine absolute http(s)-Adresse ist. */
function permaLink(guid: unknown): string | undefined {
  const value = str(guid);
  if (!value || obj(guid)?.isPermaLink === false) return undefined;
  return /^https?:\/\//i.test(value) ? value : undefined;
}

function mapRssLike(feed: Loose, format: 'rss' | 'rdf', feedUrl: string): ParsedFeed {
  const siteUrl = absolute(str(feed.link), feedUrl);
  const base = siteUrl ?? feedUrl;
  const items = arr(feed.items)
    .map(obj)
    .filter((i): i is Loose => !!i)
    .slice(0, MAX_ITEMS_PER_FETCH)
    .map((item) => {
      const content = obj(item.content);
      const dc = obj(item.dc);
      return finishItem(
        {
          guid: str(item.guid),
          link: str(item.link) ?? permaLink(item.guid),
          title: str(item.title),
          author: authorOf(item),
          publishedAt: date(item.pubDate, dc?.date, ...arr(dc?.dates)),
          html: str(content?.encoded) ?? str(item.description),
          imageUrl: mediaImage(item),
        },
        base,
      );
    });
  return {
    format,
    title: plainTitle(str(feed.title)) ?? new URL(feedUrl).hostname,
    ...(siteUrl ? { siteUrl } : {}),
    ...(str(feed.description) ? { description: str(feed.description)! } : {}),
    items: items.filter((i): i is ParsedItem => i !== null),
  };
}

function mapAtom(feed: Loose, feedUrl: string): ParsedFeed {
  const siteUrl = absolute(atomLink(feed.links), feedUrl);
  const base = siteUrl ?? feedUrl;
  const items = arr(feed.entries)
    .map(obj)
    .filter((i): i is Loose => !!i)
    .slice(0, MAX_ITEMS_PER_FETCH)
    .map((entry) =>
      finishItem(
        {
          guid: str(entry.id),
          link: atomLink(entry.links),
          title: str(entry.title),
          author: authorOf(entry),
          publishedAt: date(entry.published, entry.updated),
          html: str(entry.content) ?? str(entry.summary),
          imageUrl: mediaImage(entry),
        },
        base,
      ),
    );
  return {
    format: 'atom',
    title: plainTitle(str(feed.title)) ?? new URL(feedUrl).hostname,
    ...(siteUrl ? { siteUrl } : {}),
    ...(str(feed.subtitle) ? { description: str(feed.subtitle)! } : {}),
    items: items.filter((i): i is ParsedItem => i !== null),
  };
}

function escapeText(text: string): string {
  return `<p>${text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/\n{2,}/g, '</p><p>')}</p>`;
}

function mapJson(feed: Loose, feedUrl: string): ParsedFeed {
  const siteUrl = absolute(str(feed.home_page_url), feedUrl);
  const base = siteUrl ?? feedUrl;
  const items = arr(feed.items)
    .map(obj)
    .filter((i): i is Loose => !!i)
    .slice(0, MAX_ITEMS_PER_FETCH)
    .map((item) => {
      const textContent = str(item.content_text) ?? str(item.summary);
      return finishItem(
        {
          guid: str(item.id),
          link: str(item.url) ?? str(item.external_url),
          title: str(item.title),
          author: authorOf(item),
          publishedAt: date(item.date_published, item.date_modified),
          html: str(item.content_html) ?? (textContent ? escapeText(textContent) : undefined),
          imageUrl: str(item.image) ?? str(item.banner_image),
        },
        base,
      );
    });
  return {
    format: 'json',
    title: plainTitle(str(feed.title)) ?? new URL(feedUrl).hostname,
    ...(siteUrl ? { siteUrl } : {}),
    ...(str(feed.description) ? { description: str(feed.description)! } : {}),
    items: items.filter((i): i is ParsedItem => i !== null),
  };
}

/** Ermittelt die Zeichenkodierung aus Content-Type oder XML-Deklaration. */
export function decodeBody(bytes: Uint8Array, contentType?: string | null): string {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(contentType ?? '')?.[1];
  const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const head = new TextDecoder('latin1').decode(bytes.subarray(hasBom ? 3 : 0, 200));
  const fromProlog = /^\s*<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(head)?.[1];
  const htmlHead = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(htmlHead)?.[1];
  for (const label of [fromHeader, fromProlog, fromMeta, 'utf-8']) {
    if (!label) continue;
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      /* unbekannte Kodierung: nächste versuchen */
    }
  }
  return new TextDecoder().decode(bytes);
}

/** Erkennt das Format und wandelt den Feed in eine einheitliche Struktur um. */
export interface ParseOptions {
  /** Liefert true für bereits bekannte Dubletten-Hashes; solche Einträge entfallen. */
  skip?: (hash: string) => boolean;
}

export function parseFeedText(
  text: string,
  feedUrl: string,
  options: ParseOptions = {},
): ParsedFeed {
  skipKnown = options.skip;
  try {
    return parseFeedTextInner(text, feedUrl);
  } finally {
    skipKnown = undefined;
  }
}

function parseFeedTextInner(text: string, feedUrl: string): ParsedFeed {
  let input: string | object = text.replace(/^\uFEFF/, '');
  const trimmed = (input as string).trimStart();
  if (trimmed.startsWith('{')) {
    try {
      input = JSON.parse(trimmed) as object;
    } catch {
      throw new FeedParseError();
    }
  }
  let result: { format: string; feed: unknown };
  try {
    result = parseFeed(input) as { format: string; feed: unknown };
  } catch {
    throw new FeedParseError();
  }
  const feed = obj(result.feed) ?? {};
  switch (result.format) {
    case 'rss':
      return mapRssLike(feed, 'rss', feedUrl);
    case 'rdf':
      return mapRssLike(feed, 'rdf', feedUrl);
    case 'atom':
      return mapAtom(feed, feedUrl);
    case 'json':
      return mapJson(feed, feedUrl);
    default:
      throw new FeedParseError();
  }
}

export function parseFeedBody(
  bytes: Uint8Array,
  contentType: string | null | undefined,
  feedUrl: string,
  options: ParseOptions = {},
): ParsedFeed {
  return parseFeedText(decodeBody(bytes, contentType), feedUrl, options);
}
