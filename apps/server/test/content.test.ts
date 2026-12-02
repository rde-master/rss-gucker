import { existsSync, readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ContentWorker } from '../src/content/worker.js';
import { entries, feeds, images } from '../src/db/schema.js';
import { extractPngFromIco } from '../src/images/ico.js';
import { ImageStore } from '../src/images/store.js';
import { publicOnlyPolicy } from '../src/net/address-policy.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { testHttpClient } from './helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

const paragraph = (n: number) =>
  `<p>Absatz ${n}: Dies ist ein ausführlicher Artikeltext über Feed-Reader, Datenschutz und Selbst-Hosting, der deutlich länger ist als der Anriss im Feed.</p>`;

function articlePage(server: string, title: string, image = '/bild.png'): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
    <meta property="og:image" content="${image}">
    <script>window.evil = 1</script></head>
    <body><nav>Menü Startseite Impressum</nav>
    <article><h1>${title}</h1><h2>Zwischenüberschrift</h2>${[1, 2, 3, 4, 5].map(paragraph).join('')}
    <p><a href="/weiter">Weiterlesen</a> <img src="/inline.png"></p></article>
    <footer>Fußzeile</footer></body></html>`;
}

function feedXml(
  server: string,
  items: { guid: string; path: string; title: string; image?: string }[],
) {
  return `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Inhalte</title><link>${server}/</link>${items
    .map(
      (i) =>
        `<item><guid>${i.guid}</guid><title>${i.title}</title><link>${server}${i.path}</link><description>Kurzer Anriss zu ${i.title}</description>${
          i.image ? `<media:thumbnail url="${server}${i.image}"/>` : ''
        }</item>`,
    )
    .join('')}</channel></rss>`;
}

describe('content worker, images and icons', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let worker: ContentWorker;
  let png: Buffer;

  beforeAll(async () => {
    server = await startTestServer();
    png = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#0ea5e9' } })
      .png()
      .toBuffer();
    const iconPng = await sharp({
      create: { width: 48, height: 48, channels: 4, background: '#f97316' },
    })
      .png()
      .toBuffer();
    // ICO-Datei mit eingebettetem PNG
    const header = Buffer.alloc(22);
    header.writeUInt16LE(0, 0);
    header.writeUInt16LE(1, 2);
    header.writeUInt16LE(1, 4);
    header.writeUInt8(48, 6);
    header.writeUInt8(48, 7);
    header.writeUInt32LE(iconPng.length, 14);
    header.writeUInt32LE(22, 18);
    const ico = Buffer.concat([header, iconPng]);

    server.route('/bild.png', (_req, res) => {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(png);
    });
    server.route('/favicon.ico', (_req, res) => {
      res.writeHead(200, { 'content-type': 'image/x-icon' });
      res.end(ico);
    });
    server.route(
      '/',
      send('<html><head><title>Start</title></head><body>Start</body></html>', 'text/html'),
    );
    server.route(
      '/artikel/lang',
      send(articlePage(server.url, 'Langer Artikel'), 'text/html; charset=utf-8'),
    );
    server.route('/artikel/kurz', send('<html><body><p>Zu kurz.</p></body></html>', 'text/html'));
    server.route('/kein-html', send('{"json": true}', 'application/json'));
    server.route(
      '/privat',
      send(articlePage(server.url, 'Privat', 'http://10.0.0.1/bild.png'), 'text/html'),
    );
    server.route(
      '/feed.xml',
      send(
        feedXml(server.url, [
          { guid: 'lang', path: '/artikel/lang', title: 'Langer Artikel' },
          { guid: 'kurz', path: '/artikel/kurz', title: 'Kurzer Artikel', image: '/bild.png' },
          { guid: 'fehlt', path: '/gibt-es-nicht', title: 'Fehlender Artikel' },
          { guid: 'json', path: '/kein-html', title: 'Kein HTML' },
        ]),
        'application/rss+xml',
      ),
    );
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    t = await createTestApp();
    cookie = await t.login(ADMIN.username, ADMIN.password);
    worker = new ContentWorker(t.database.db, t.app.ctx.http, t.app.ctx.images, t.app.log);
    const categoryId = (await api('GET', '/api/categories')).json()[0].id;
    expect(
      (await api('POST', '/api/feeds', { url: `${server.url}/feed.xml`, categoryId })).statusCode,
    ).toBe(201);
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST', url: string, payload?: object, c = cookie) =>
    t.request({ method, url, cookie: c, ...(payload ? { payload } : {}) });
  const entryByTitle = (title: string) =>
    t.database.db.select().from(entries).where(eq(entries.title, title)).get()!;

  it('loads full text, strips scripts and chrome, and creates markdown and text', async () => {
    expect(worker.pendingEntries()).toHaveLength(4);
    await worker.processEntries();
    expect(worker.pendingEntries()).toHaveLength(0);

    const e = entryByTitle('Langer Artikel');
    expect(e.fulltextStatus).toBe('done');
    expect(e.contentHtml).toContain('Absatz 5');
    expect(e.contentHtml).not.toMatch(/<script|window\.evil|Fußzeile/);
    expect(e.contentHtml).toContain(`href="${server.url}/weiter"`);
    expect(e.contentMarkdown).toContain('## Zwischenüberschrift');
    expect(e.contentMarkdown).toContain(`[Weiterlesen](${server.url}/weiter)`);
    expect(e.contentMarkdown).not.toContain('inline.png');
    expect(e.contentText).toContain('Absatz 3');

    const detail = (await api('GET', `/api/entries/${e.id}`)).json();
    expect(detail).toMatchObject({ fulltextStatus: 'done' });
    expect(detail.html).toContain('Absatz 5');
  });

  it('falls back to the summary when the article is too short, missing or not html', async () => {
    await worker.processEntries();
    for (const title of ['Kurzer Artikel', 'Fehlender Artikel', 'Kein HTML']) {
      const e = entryByTitle(title);
      expect(e.fulltextStatus, title).toBe('fallback');
      expect(e.contentHtml, title).toContain(`Kurzer Anriss zu ${title}`);
      expect(e.contentMarkdown, title).toContain(`Kurzer Anriss zu ${title}`);
    }
    const events = t.database.sqlite
      .prepare("SELECT value FROM events WHERE type = 'entry.fulltext'")
      .all() as { value: number }[];
    expect(events.map((x) => x.value).sort()).toEqual([0, 0, 0, 1]);
  });

  it('caches images from the feed or og:image, resized, served only from the own store', async () => {
    await worker.processEntries();
    const withFeedImage = entryByTitle('Kurzer Artikel'); // media:thumbnail
    const withOgImage = entryByTitle('Langer Artikel'); // og:image der Seite
    expect(withFeedImage.imageId).not.toBeNull();
    expect(withOgImage.imageId).toBe(withFeedImage.imageId); // gleiche Quelle → ein Bild
    expect(withOgImage.imageUrl).toBe(`${server.url}/bild.png`);

    const list = (await api('GET', '/api/entries?state=unread')).json().items as {
      title: string;
      imageUrl: string | null;
    }[];
    const listed = list.find((x) => x.title === 'Kurzer Artikel')!;
    expect(listed.imageUrl).toBe(`/api/images/${withFeedImage.imageId}`);
    expect(list.find((x) => x.title === 'Fehlender Artikel')!.imageUrl).toBeNull();

    const res = await api('GET', listed.imageUrl!);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    const meta = await sharp(res.rawPayload).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(800);

    // Nur der Besitzer bekommt das Bild.
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    expect((await api('GET', listed.imageUrl!, undefined, b)).statusCode).toBe(404);
    expect((await t.request({ method: 'GET', url: listed.imageUrl! })).statusCode).toBe(401);
  });

  it('stores feed images in a fast pass before the full text and reports them via /images', async () => {
    const kurz = entryByTitle('Kurzer Artikel');
    const lang = entryByTitle('Langer Artikel');
    let listed = (await api('GET', '/api/entries?state=unread')).json().items as {
      id: number;
      imageUrl: string | null;
      imagePending: boolean;
    }[];
    expect(listed.every((e) => e.imagePending && e.imageUrl === null)).toBe(true);

    expect(await worker.processImages()).toBe(1); // nur der Eintrag mit Feed-Bild
    expect(await worker.processImages()).toBe(0); // nicht erneut versucht
    const afterFast = entryByTitle('Kurzer Artikel');
    expect(afterFast.imageId).not.toBeNull();
    expect(afterFast.fulltextStatus).toBe('pending');

    const ids = `${kurz.id},${lang.id},999999`;
    let images = (await api('GET', `/api/entries/images?ids=${ids}`)).json().items;
    expect(images).toEqual(
      expect.arrayContaining([
        { id: kurz.id, imageUrl: `/api/images/${afterFast.imageId}`, imagePending: false },
        { id: lang.id, imageUrl: null, imagePending: true },
      ]),
    );
    expect(images).toHaveLength(2);

    // Volltext lädt das Feed-Bild nicht noch einmal und ergänzt og:image.
    await worker.processEntries();
    expect(entryByTitle('Kurzer Artikel').imageId).toBe(afterFast.imageId);
    images = (await api('GET', `/api/entries/images?ids=${ids}`)).json().items;
    expect(images.every((i: { imagePending: boolean }) => !i.imagePending)).toBe(true);
    listed = (await api('GET', '/api/entries?state=unread')).json().items;
    expect(listed.find((e) => e.id === lang.id)!.imageUrl).toBe(
      `/api/images/${entryByTitle('Langer Artikel').imageId}`,
    );

    // Nur eigene Einträge, Eingaben geprüft.
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    expect((await api('GET', `/api/entries/images?ids=${ids}`, undefined, b)).json().items).toEqual(
      [],
    );
    for (const bad of ['', 'abc', '1,-2', Array.from({ length: 201 }, (_, i) => i + 1).join(',')]) {
      expect((await api('GET', `/api/entries/images?ids=${bad}`)).statusCode, bad).toBe(400);
    }
  });

  it('falls back to og:image when the feed image fails, newest entries first', async () => {
    const e = entryByTitle('Langer Artikel');
    t.database.db
      .update(entries)
      .set({
        imageUrl: `${server.url}/gibt-es-nicht.png`,
        publishedAt: new Date(Date.now() + 1000),
      })
      .where(eq(entries.id, e.id))
      .run();
    expect(worker.pendingEntries(1)[0]!.id).toBe(e.id);
    await worker.processImages();
    expect(entryByTitle('Langer Artikel')).toMatchObject({ imageTried: true, imageId: null });
    await worker.processEntries();
    const done = entryByTitle('Langer Artikel');
    expect(done.imageId).not.toBeNull();
    expect(done.imageUrl).toBe(`${server.url}/bild.png`);
  });

  it('never loads images from private addresses', async () => {
    const strict = new ContentWorker(
      t.database.db,
      testHttpClient(publicOnlyPolicy),
      new ImageStore(t.database.db, testHttpClient(publicOnlyPolicy), t.config.dataDir),
      t.app.log,
    );
    const e = entryByTitle('Kurzer Artikel');
    await strict.processEntry({
      id: e.id,
      userId: e.userId,
      link: e.link,
      summaryHtml: e.summaryHtml,
      imageUrl: 'http://10.0.0.1/bild.png',
    });
    expect(entryByTitle('Kurzer Artikel').imageId).toBeNull();
    expect(t.database.db.select().from(images).all()).toHaveLength(0);
  });

  it('fetches feed icons, including png inside ico files', async () => {
    expect(extractPngFromIco(new Uint8Array([1, 2, 3]))).toBeNull();
    await worker.processIcons();
    const feed = t.database.db.select().from(feeds).get()!;
    expect(feed.iconImageId).not.toBeNull();
    expect(feed.iconCheckedAt).not.toBeNull();
    const dto = (await api('GET', `/api/feeds/${feed.id}`)).json();
    expect(dto.iconUrl).toBe(`/api/images/${feed.iconImageId}`);
    const res = await api('GET', dto.iconUrl);
    expect(res.headers['content-type']).toBe('image/png');
    expect((await sharp(res.rawPayload).metadata()).width).toBe(64);
    // Erneuter Durchlauf erst nach einer Woche.
    expect(await worker.processIcons()).toBe(0);
  });

  it('stores image files in the data volume', async () => {
    await worker.processEntries();
    const img = t.database.db.select().from(images).get()!;
    expect(existsSync(t.app.ctx.images.pathOf(img))).toBe(true);
    expect(img).toMatchObject({
      kind: 'entry',
      contentType: 'image/webp',
      width: 1200,
      height: 800,
    });
  });

  it('re-queues entries whose stored full text is a cookie consent dialog', async () => {
    await worker.processEntries();
    const consent =
      'Accept cookies. Visit the site as usual with advertising and tracking. Consent is not possible inside an iFrame.';
    const wall = entryByTitle('Kurzer Artikel');
    t.database.db
      .update(entries)
      .set({ fulltextStatus: 'done', contentText: consent, contentHtml: `<p>${consent}</p>` })
      .where(eq(entries.id, wall.id))
      .run();

    const sql = readFileSync(
      new URL('../drizzle/0010_entries_refetch_consent_walls.sql', import.meta.url),
      'utf8',
    );
    t.database.sqlite.exec(sql);
    expect(entryByTitle('Kurzer Artikel').fulltextStatus).toBe('pending');
    expect(entryByTitle('Langer Artikel').fulltextStatus).toBe('done');

    await worker.processEntries();
    const repaired = entryByTitle('Kurzer Artikel');
    expect(repaired.fulltextStatus).toBe('fallback');
    expect(repaired.contentText).toContain('Kurzer Anriss');
  });
});
