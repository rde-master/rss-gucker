import type { FeedCandidate } from '@rss-gucker/shared';
import { badRequest } from '../lib/errors.js';
import { HttpError, type HttpClient } from '../net/http-client.js';
import { describeFetchError, FEED_ACCEPT, loadFeed } from './fetcher.js';
import { decodeBody, FeedParseError, parseFeedText } from './parse.js';
import { parseHtmlDocument } from './sanitize.js';

const FEED_TYPES = [
  'application/rss+xml',
  'application/atom+xml',
  'application/feed+json',
  'application/json',
  'application/rdf+xml',
  'application/xml',
  'text/xml',
];

const COMMON_PATHS = [
  '/feed',
  '/rss',
  '/feed.xml',
  '/rss.xml',
  '/atom.xml',
  '/index.xml',
  '/feed.json',
];
const MAX_CANDIDATES = 10;

/** Ergänzt fehlendes Schema (https://) und prüft die Adresse grob. */
export function normalizeInputUrl(input: string): string {
  const trimmed = input.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error();
    url.hash = '';
    return url.toString();
  } catch {
    throw badRequest('Das ist keine gültige Web-Adresse', 'invalid_url');
  }
}

function linkCandidates(html: string, baseUrl: string): string[] {
  const doc = parseHtmlDocument(html);
  const urls: string[] = [];
  for (const link of doc.querySelectorAll('link[href]')) {
    const rel = (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/);
    const type = (link.getAttribute('type') ?? '').toLowerCase().split(';')[0]!.trim();
    if (!rel.includes('alternate') && !rel.includes('feed')) continue;
    if (type && !FEED_TYPES.includes(type)) continue;
    if (!type && !rel.includes('feed')) continue;
    try {
      urls.push(new URL(link.getAttribute('href')!, baseUrl).toString());
    } catch {
      /* ungültig */
    }
  }
  return [...new Set(urls)];
}

async function verify(http: HttpClient, url: string): Promise<FeedCandidate | null> {
  try {
    const { result, parsed } = await loadFeed(http, url);
    if (!parsed) return null;
    return {
      url: result.url,
      title: parsed.title,
      format: parsed.format,
      itemCount: parsed.items.length,
    };
  } catch {
    return null;
  }
}

/**
 * Sucht Feeds zu einer Adresse: Ist die Adresse selbst ein Feed, wird er geliefert.
 * Sonst werden Link-Tags im HTML ausgewertet und, falls keine vorhanden sind,
 * übliche Pfade probiert. Alle Treffer sind geprüft und parsebar.
 */
export async function discoverFeeds(http: HttpClient, input: string): Promise<FeedCandidate[]> {
  const url = normalizeInputUrl(input);
  let page;
  try {
    page = await http.get(url, { headers: { accept: `${FEED_ACCEPT}, text/html;q=0.7` } });
  } catch (error) {
    if (error instanceof HttpError && error.code === 'blocked') {
      throw badRequest(error.message, 'blocked');
    }
    throw badRequest(
      `Die Adresse konnte nicht geladen werden: ${describeFetchError(error)}`,
      'fetch_failed',
    );
  }
  if (page.status < 200 || page.status >= 300) {
    throw badRequest(
      `Die Adresse konnte nicht geladen werden: Status ${page.status}`,
      'fetch_failed',
    );
  }

  const text = decodeBody(page.body, page.headers.get('content-type'));
  try {
    const parsed = parseFeedText(text, page.url);
    return [
      { url: page.url, title: parsed.title, format: parsed.format, itemCount: parsed.items.length },
    ];
  } catch (error) {
    if (!(error instanceof FeedParseError)) throw error;
  }

  let candidates = linkCandidates(text, page.url).slice(0, MAX_CANDIDATES);
  if (candidates.length === 0) {
    const origin = new URL(page.url).origin;
    candidates = COMMON_PATHS.map((path) => origin + path);
  }
  const verified = await Promise.all(candidates.map((candidate) => verify(http, candidate)));
  const seen = new Set<string>();
  return verified.filter((c): c is FeedCandidate => {
    if (!c || seen.has(c.url)) return false;
    seen.add(c.url);
    return true;
  });
}
