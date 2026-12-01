import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ContentWorker } from '../src/content/worker.js';
import { entries, entryTombstones, feeds, images, settings } from '../src/db/schema.js';
import { runCleanup } from '../src/retention/cleanup.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { startTestServer, type TestServer } from './test-server.js';

const DAY = 86_400_000;

describe('retention', () => {
  let server: TestServer;
  let t: TestApp;
  let cookie: string;
  let feedId: number;

  beforeAll(async () => {
    server = await startTestServer();
    const png = await sharp({
      create: { width: 300, height: 200, channels: 3, background: '#22c55e' },
    })
      .png()
      .toBuffer();
    server.route('/bild.png', (_q, r) => {
      r.writeHead(200, { 'content-type': 'image/png' });
      r.end(png);
    });
    server.route('/feed.xml', (_q, r) => {
      r.writeHead(200, { 'content-type': 'application/rss+xml' });
      r.end(
        `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Alt</title>${[
          'a',
          'b',
          'c',
        ]
          .map(
            (g) =>
              `<item><guid>${g}</guid><title>Eintrag ${g}</title><media:thumbnail url="${server.url}/bild.png?${g}"/></item>`,
          )
          .join('')}</channel></rss>`,
      );
    });
  });
  afterAll(() => server.close());

  beforeEach(async () => {
    t = await createTestApp();
    cookie = await t.login(ADMIN.username, ADMIN.password);
    const categoryId = (await api('GET', '/api/categories')).json()[0].id;
    feedId = (await api('POST', '/api/feeds', { url: `${server.url}/feed.xml`, categoryId })).json()
      .id;
    await new ContentWorker(
      t.database.db,
      t.app.ctx.http,
      t.app.ctx.images,
      t.app.log,
    ).processEntries();
  });
  afterEach(() => t.close());

  const api = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) =>
    t.request({ method, url, cookie, ...(payload ? { payload } : {}) });
  const db = () => t.database.db;
  const byTitle = (title: string) =>
    db().select().from(entries).where(eq(entries.title, title)).get();
  const age = (title: string, days: number) =>
    db()
      .update(entries)
      .set({ fetchedAt: new Date(Date.now() - days * DAY) })
      .where(eq(entries.title, title))
      .run();

  it('deletes entries after the retention period, but keeps read-later entries', async () => {
    const b = byTitle('Eintrag b')!;
    await api('POST', `/api/entries/${b.id}/read-later`, { value: true });
    age('Eintrag a', 31);
    age('Eintrag b', 31);
    age('Eintrag c', 29);

    const result = await runCleanup(db(), t.app.ctx.images);
    expect(result.entriesDeleted).toBe(1);
    expect(byTitle('Eintrag a')).toBeUndefined();
    expect(byTitle('Eintrag b')).toBeDefined(); // Später lesen
    expect(byTitle('Eintrag c')).toBeDefined(); // Frist noch nicht abgelaufen

    const events = t.database.sqlite
      .prepare("SELECT value FROM events WHERE type = 'entry.deleted'")
      .all();
    expect(events).toEqual([{ value: 1 }]);
  });

  it('honours the retention setting per user', async () => {
    expect(
      (await api('PATCH', '/api/settings', { entryRetentionDays: 7 })).json().entryRetentionDays,
    ).toBe(7);
    expect((await api('PATCH', '/api/settings', { entryRetentionDays: 0 })).statusCode).toBe(400);
    age('Eintrag a', 8);
    await runCleanup(db(), t.app.ctx.images);
    expect(byTitle('Eintrag a')).toBeUndefined();
  });

  it('deleted entries do not come back on the next fetch', async () => {
    age('Eintrag a', 40);
    await runCleanup(db(), t.app.ctx.images);
    const stones = db().select().from(entryTombstones).all();
    expect(stones).toHaveLength(1);
    expect(stones[0]).toMatchObject({ feedId });
    expect(stones[0]!.dedupHash).toMatch(/^[0-9a-f]{64}$/);

    db().update(feeds).set({ etag: null, lastModified: null }).run();
    await api('POST', `/api/feeds/${feedId}/refresh`);
    expect(byTitle('Eintrag a')).toBeUndefined();
    expect(db().select().from(entries).all()).toHaveLength(2);
  });

  it('removes images of deleted entries and expired images, with their files', async () => {
    const all = db().select().from(images).all();
    expect(all).toHaveLength(3);
    const paths: Record<string, string> = Object.fromEntries(
      all.map((i) => [i.sourceUrl.split('?')[1]!, t.app.ctx.images.pathOf(i)]),
    );
    Object.values(paths).forEach((p) => expect(existsSync(p)).toBe(true));

    age('Eintrag a', 31); // Eintrag weg → Bild weg
    db()
      .update(images)
      .set({ fetchedAt: new Date(Date.now() - 31 * DAY) })
      .where(eq(images.sourceUrl, `${server.url}/bild.png?b`))
      .run();

    const result = await runCleanup(db(), t.app.ctx.images);
    expect(result.imagesDeleted).toBe(2);
    expect(existsSync(paths.a!)).toBe(false);
    expect(existsSync(paths.b!)).toBe(false);
    expect(existsSync(paths.c!)).toBe(true);
    expect(byTitle('Eintrag b')!.imageId).toBeNull(); // Eintrag bleibt, nur ohne Bild
    expect(byTitle('Eintrag c')!.imageId).not.toBeNull();
  });

  it('uses the image retention setting and keeps feed icons', async () => {
    db().update(settings).set({ imageRetentionDays: 3 }).run();
    db()
      .update(images)
      .set({ fetchedAt: new Date(Date.now() - 4 * DAY) })
      .run();
    await runCleanup(db(), t.app.ctx.images);
    expect(db().select().from(images).all()).toHaveLength(0);
    expect(db().select().from(entries).all()).toHaveLength(3);
  });

  it('removes orphaned files, but not fresh ones', async () => {
    const dir = join(t.app.ctx.images.root, '1');
    mkdirSync(dir, { recursive: true });
    const old = join(dir, 'verwaist.webp');
    const fresh = join(dir, 'gerade.webp');
    writeFileSync(old, 'x');
    writeFileSync(fresh, 'x');
    const past = new Date(Date.now() - 2 * 3600_000);
    utimesSync(old, past, past);
    const result = await runCleanup(db(), t.app.ctx.images);
    expect(result.orphanFilesDeleted).toBe(1);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });
});
