import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dedupHash } from '../src/feeds/dedup.js';
import { FeedParseError, parseFeedBody, parseFeedText } from '../src/feeds/parse.js';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name));

describe('parseFeed', () => {
  it('parses RSS 2.0 with content, author, dates and images', () => {
    const feed = parseFeedBody(
      fixture('rss2.xml'),
      'application/rss+xml',
      'https://blog.example.com/feed',
    );
    expect(feed.format).toBe('rss');
    expect(feed.title).toBe('Beispiel-Blog');
    expect(feed.siteUrl).toBe('https://blog.example.com/');
    expect(feed.items).toHaveLength(3);

    const [first, second, third] = feed.items;
    expect(first).toMatchObject({
      guid: 'artikel-1',
      link: 'https://blog.example.com/artikel/1',
      title: 'Größer & schöner',
      author: 'Erika Muster',
      imageUrl: 'https://blog.example.com/bilder/a.jpg',
    });
    expect(first!.publishedAt?.toISOString()).toBe('2026-11-30T10:00:00.000Z');
    expect(first!.text).toContain('Voller Text');

    expect(second!.imageUrl).toBe('https://cdn.example.com/thumb.jpg');
    expect(second!.publishedAt?.toISOString()).toBe('2026-11-29T08:00:00.000Z');

    expect(third!.title).toMatch(/^Ein Eintrag ganz ohne Titel/);
    expect(third!.imageUrl).toBe('https://cdn.example.com/enc.png');
  });

  it('sanitizes HTML: no scripts, handlers, styles, iframes or javascript links', () => {
    const feed = parseFeedBody(fixture('rss2.xml'), null, 'https://blog.example.com/feed');
    const html = feed.items[0]!.html!;
    expect(html).not.toMatch(/script|onclick|iframe|style=|javascript:/i);
    expect(html).toContain('href="https://blog.example.com/mehr"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('parses Atom with html titles and relative links', () => {
    const feed = parseFeedBody(fixture('atom.xml'), null, 'https://news.example.org/atom.xml');
    expect(feed.format).toBe('atom');
    expect(feed.title).toBe('Atom-Nachrichten');
    expect(feed.siteUrl).toBe('https://news.example.org/');
    expect(feed.description).toBe('Neues aus aller Welt');
    expect(feed.items[0]).toMatchObject({
      guid: 'urn:uuid:1',
      title: 'Erste Meldung',
      link: 'https://news.example.org/meldung/1',
      author: 'Max Presse',
    });
    expect(feed.items[0]!.publishedAt?.toISOString()).toBe('2026-11-30T08:00:00.000Z');
    expect(feed.items[0]!.html).toContain('Inhalt der Meldung');
    expect(feed.items[1]!.publishedAt?.toISOString()).toBe('2026-11-29T08:00:00.000Z');
    expect(feed.items[1]!.text).toBe('Nur Zusammenfassung');
  });

  it('parses RSS 1.0 (RDF)', () => {
    const feed = parseFeedBody(fixture('rdf.xml'), null, 'https://rdf.example.net/rss');
    expect(feed.format).toBe('rdf');
    expect(feed.items[0]).toMatchObject({
      title: 'RDF-Eintrag',
      link: 'https://rdf.example.net/a',
      author: 'Rita',
    });
    expect(feed.items[0]!.publishedAt?.toISOString()).toBe('2026-11-28T10:00:00.000Z');
  });

  it('parses JSON Feed including text-only items', () => {
    const feed = parseFeedBody(
      fixture('feed.json'),
      'application/feed+json',
      'https://json.example.com/feed.json',
    );
    expect(feed.format).toBe('json');
    expect(feed.items[0]).toMatchObject({
      guid: 'j1',
      title: 'JSON-Eintrag',
      author: 'Jana',
      imageUrl: 'https://json.example.com/bild.jpg',
    });
    expect(feed.items[1]!.html).toBe('<p>Nur Text &lt;kein html&gt;</p>');
    expect(feed.items[1]!.title).toBe('Nur Text <kein html>');
  });

  it('decodes the encoding from the XML declaration', () => {
    const feed = parseFeedBody(
      fixture('latin1.xml'),
      'application/xml',
      'https://latin.example.com/rss',
    );
    expect(feed.title).toBe('Umlaute äöü');
    expect(feed.items[0]!.title).toBe('Straße');
  });

  it('rejects HTML and garbage', () => {
    expect(() => parseFeedText('<html><body>Hallo</body></html>', 'https://x.example')).toThrow(
      FeedParseError,
    );
    expect(() => parseFeedText('{ kaputt', 'https://x.example')).toThrow(FeedParseError);
    expect(() => parseFeedText('', 'https://x.example')).toThrow(FeedParseError);
  });
});

describe('guid as link', () => {
  const feed = (guid: string) =>
    `<?xml version="1.0"?><rss version="2.0"><channel><title>G</title><item><title>T</title>${guid}</item></channel></rss>`;
  it('uses permalink guids that are urls', () => {
    expect(
      parseFeedText(feed('<guid>https://g.example/1</guid>'), 'https://g.example/feed').items[0]!
        .link,
    ).toBe('https://g.example/1');
  });
  it('ignores guids that are no urls or no permalinks', () => {
    expect(
      parseFeedText(feed('<guid>beitrag-1</guid>'), 'https://g.example/feed').items[0]!.link,
    ).toBeUndefined();
    expect(
      parseFeedText(
        feed('<guid isPermaLink="false">https://g.example/1</guid>'),
        'https://g.example/feed',
      ).items[0]!.link,
    ).toBeUndefined();
  });
});

describe('dedupHash', () => {
  it('uses the guid when present', () => {
    expect(dedupHash({ guid: 'a', link: 'x', title: 't' })).toBe(
      dedupHash({ guid: 'a', title: 'anders' }),
    );
  });

  it('falls back to link and title', () => {
    const a = dedupHash({ link: 'https://x/1', title: 'Titel' });
    expect(dedupHash({ link: 'https://x/1', title: 'Titel' })).toBe(a);
    expect(dedupHash({ link: 'https://x/1', title: 'Neuer Titel' })).not.toBe(a);
    expect(dedupHash({ guid: '  ', link: 'https://x/1', title: 'Titel' })).toBe(a);
  });
});

describe('decodeBody', () => {
  it('handles a UTF-8 byte order mark', () => {
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Bömchen</title><item><title>Ä</title><guid>1</guid></item></channel></rss>';
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(xml)]);
    expect(parseFeedBody(bytes, null, 'https://bom.example/').title).toBe('Bömchen');
  });
});

describe('skipping known items', () => {
  it('computes the same hash before sanitizing as afterwards', () => {
    for (const [name, url] of [
      ['rss2.xml', 'https://blog.example.com/feed'],
      ['atom.xml', 'https://news.example.org/atom.xml'],
      ['rdf.xml', 'https://rdf.example.net/rss'],
      ['feed.json', 'https://json.example.com/feed.json'],
    ] as const) {
      const full = parseFeedBody(fixture(name), null, url);
      const known = new Set(full.items.map((i) => dedupHash(i)));
      const again = parseFeedBody(fixture(name), null, url, { skip: (h) => known.has(h) });
      // Nur Einträge ohne GUID und ohne Titel können nicht vorab erkannt werden.
      const unskippable = full.items.filter(
        (i) => !i.guid && i.title.startsWith('Ein Eintrag ganz ohne Titel'),
      );
      expect(
        again.items.map((i) => i.title),
        name,
      ).toEqual(unskippable.map((i) => i.title));
    }
  });
});
