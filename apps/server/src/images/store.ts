import { mkdirSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import type { Db } from '../db/client.js';
import { entries, feeds, images } from '../db/schema.js';
import { sha256 } from '../lib/crypto.js';
import type { HttpClient } from '../net/http-client.js';
import { extractPngFromIco } from './ico.js';

// Wenig Speicher, keine Parallelität in libvips – der Server macht nebenher anderes.
sharp.cache(false);
sharp.concurrency(1);

export type ImageKind = 'entry' | 'icon';

const LIMITS: Record<ImageKind, { maxBytes: number }> = {
  entry: { maxBytes: 10 * 1024 * 1024 },
  icon: { maxBytes: 1024 * 1024 },
};
/** Schutz vor „Dekompressionsbomben“. */
const MAX_INPUT_PIXELS = 40_000_000;

export interface StoredImage {
  id: number;
  bytes: number;
}

/**
 * Bildspeicher im Volume (`<DATA_DIR>/images/<nutzer>/<id>.<ext>`). Bilder werden
 * nur über den abgesicherten HTTP-Client geladen, verkleinert, neu kodiert
 * (Metadaten fallen dabei weg) und ausschließlich über die eigene API ausgeliefert.
 */
export class ImageStore {
  readonly root: string;

  constructor(
    private readonly db: Db,
    private readonly http: HttpClient,
    dataDir: string,
  ) {
    this.root = join(dataDir, 'images');
    mkdirSync(this.root, { recursive: true });
  }

  pathOf(image: { userId: number; fileName: string }): string {
    return join(this.root, String(image.userId), image.fileName);
  }

  private async convert(kind: ImageKind, input: Uint8Array, contentType: string) {
    let source: Uint8Array = input;
    if (contentType.includes('icon') || contentType.includes('ico')) {
      const png = extractPngFromIco(input);
      if (!png) throw new Error('ICO ohne PNG-Inhalt');
      source = png;
    }
    const image = sharp(source, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();
    if (kind === 'icon') {
      const { data, info } = await image
        .resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer({ resolveWithObject: true });
      return { data, info, ext: 'png', type: 'image/png' };
    }
    const { data, info } = await image
      .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer({ resolveWithObject: true });
    return { data, info, ext: 'webp', type: 'image/webp' };
  }

  /** Lädt ein Bild (oder nutzt ein bereits gespeichertes derselben Quelle). Wirft bei Fehlern. */
  async fetch(userId: number, kind: ImageKind, url: string): Promise<StoredImage> {
    const sourceHash = sha256(url);
    const existing = this.db
      .select({ id: images.id, bytes: images.bytes })
      .from(images)
      .where(
        and(eq(images.userId, userId), eq(images.kind, kind), eq(images.sourceHash, sourceHash)),
      )
      .get();
    if (existing) return existing;

    const res = await this.http.get(url, {
      headers: { accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8' },
      maxBytes: LIMITS[kind].maxBytes,
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`Bild: Status ${res.status}`);
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType && !contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
      throw new Error(`Kein Bild (${contentType})`);
    }
    if (contentType.includes('svg')) throw new Error('SVG wird nicht übernommen');

    const converted = await this.convert(kind, res.body, contentType);
    const row = this.db
      .insert(images)
      .values({
        userId,
        kind,
        sourceHash,
        sourceUrl: url,
        fileName: 'pending',
        contentType: converted.type,
        width: converted.info.width,
        height: converted.info.height,
        bytes: converted.data.length,
        fetchedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: images.id })
      .get();
    if (!row) {
      // Paralleler Abruf derselben Quelle: vorhandenes Bild verwenden.
      return this.fetch(userId, kind, url);
    }
    const fileName = `${row.id}.${converted.ext}`;
    mkdirSync(join(this.root, String(userId)), { recursive: true });
    await writeFile(join(this.root, String(userId), fileName), converted.data);
    this.db.update(images).set({ fileName }).where(eq(images.id, row.id)).run();
    return { id: row.id, bytes: converted.data.length };
  }

  get(userId: number, id: number) {
    return this.db
      .select()
      .from(images)
      .where(and(eq(images.id, id), eq(images.userId, userId)))
      .get();
  }

  async read(image: { userId: number; fileName: string }): Promise<Buffer> {
    return readFile(this.pathOf(image));
  }

  /** Löscht Bilder samt Dateien; Verweise in Einträgen und Feeds werden geleert. */
  async remove(ids: number[]): Promise<number> {
    if (ids.length === 0) return 0;
    let removed = 0;
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = this.db.select().from(images).where(inArray(images.id, chunk)).all();
      this.db.transaction((tx) => {
        tx.update(entries).set({ imageId: null }).where(inArray(entries.imageId, chunk)).run();
        tx.update(feeds)
          .set({ iconImageId: null, iconCheckedAt: null })
          .where(inArray(feeds.iconImageId, chunk))
          .run();
        tx.delete(images).where(inArray(images.id, chunk)).run();
      });
      for (const row of rows) {
        await rm(this.pathOf(row), { force: true });
        removed++;
      }
    }
    return removed;
  }
}
