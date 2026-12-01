import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, inArray, lt } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { entries, entryTombstones, images, settings } from '../db/schema.js';
import { recordEvent } from '../events/record.js';
import type { ImageStore } from '../images/store.js';
import { recordOutcomes } from '../stats/rollup.js';

const DAY = 86_400_000;
const BATCH = 2_000;

export interface CleanupResult {
  entriesDeleted: number;
  imagesDeleted: number;
  orphanFilesDeleted: number;
}

/**
 * Bereinigungslauf: löscht Einträge nach der Aufbewahrungsfrist des Nutzers (ab Abruf;
 * „Später lesen“ bleibt), hinterlegt dafür Kennzeichen (Hash der GUID bzw. von Link
 * und Titel), löscht Bilder nach ihrer eigenen Frist und räumt verwaiste Dateien auf.
 */
export async function runCleanup(
  db: Db,
  store: ImageStore,
  now = new Date(),
): Promise<CleanupResult> {
  const result: CleanupResult = { entriesDeleted: 0, imagesDeleted: 0, orphanFilesDeleted: 0 };
  const userSettings = db
    .select({
      userId: settings.userId,
      entryDays: settings.entryRetentionDays,
      imageDays: settings.imageRetentionDays,
    })
    .from(settings)
    .all();

  for (const s of userSettings) {
    const entryCutoff = new Date(now.getTime() - s.entryDays * DAY);
    let deletedForUser = 0;
    const freedImages = new Set<number>();
    for (;;) {
      const batch = db
        .select({
          id: entries.id,
          feedId: entries.feedId,
          dedupHash: entries.dedupHash,
          imageId: entries.imageId,
        })
        .from(entries)
        .where(
          and(
            eq(entries.userId, s.userId),
            eq(entries.readLater, false),
            lt(entries.fetchedAt, entryCutoff),
          ),
        )
        .limit(BATCH)
        .all();
      if (batch.length === 0) break;
      // Ausgang (gelesen/gesehen/ungelesen) für die Statistik festhalten.
      const ids = batch.map((e) => e.id);
      recordOutcomes(db.$client, `id IN (${ids.map(() => '?').join(',')})`, ids);
      db.transaction((tx) => {
        for (const e of batch) {
          tx.insert(entryTombstones)
            .values({ feedId: e.feedId, dedupHash: e.dedupHash, deletedAt: now })
            .onConflictDoNothing()
            .run();
        }
        tx.delete(entries)
          .where(
            inArray(
              entries.id,
              batch.map((e) => e.id),
            ),
          )
          .run();
      });
      batch.forEach((e) => e.imageId && freedImages.add(e.imageId));
      deletedForUser += batch.length;
    }

    // Bilder gelöschter Einträge, die kein anderer Eintrag mehr nutzt.
    const candidates = [...freedImages];
    const stillUsed = new Set(
      candidates.length
        ? db
            .select({ id: entries.imageId })
            .from(entries)
            .where(inArray(entries.imageId, candidates))
            .all()
            .map((r) => r.id)
        : [],
    );
    const unused = candidates.filter((id) => !stillUsed.has(id));

    // Bilder nach Ablauf ihrer eigenen Frist (Feed-Icons ausgenommen).
    const imageCutoff = new Date(now.getTime() - s.imageDays * DAY);
    const expired = db
      .select({ id: images.id })
      .from(images)
      .where(
        and(
          eq(images.userId, s.userId),
          eq(images.kind, 'entry'),
          lt(images.fetchedAt, imageCutoff),
        ),
      )
      .all()
      .map((r) => r.id);

    const imagesDeleted = await store.remove([...new Set([...unused, ...expired])]);
    if (deletedForUser > 0)
      recordEvent(db, { userId: s.userId, type: 'entry.deleted', value: deletedForUser });
    if (imagesDeleted > 0)
      recordEvent(db, { userId: s.userId, type: 'image.deleted', value: imagesDeleted });
    result.entriesDeleted += deletedForUser;
    result.imagesDeleted += imagesDeleted;
  }

  result.orphanFilesDeleted = await removeOrphanFiles(db, store, now);
  return result;
}

/** Dateien ohne Datensatz (z. B. nach Abbrüchen) löschen; junge Dateien bleiben (laufende Abrufe). */
async function removeOrphanFiles(db: Db, store: ImageStore, now: Date): Promise<number> {
  const known = new Set(
    db
      .select({ userId: images.userId, fileName: images.fileName })
      .from(images)
      .all()
      .map((r) => `${r.userId}/${r.fileName}`),
  );
  let removed = 0;
  let userDirs: string[];
  try {
    userDirs = await readdir(store.root);
  } catch {
    return 0;
  }
  for (const dir of userDirs) {
    let files: string[];
    try {
      files = await readdir(join(store.root, dir));
    } catch {
      continue;
    }
    for (const file of files) {
      if (known.has(`${dir}/${file}`)) continue;
      const path = join(store.root, dir, file);
      const info = await stat(path).catch(() => null);
      if (info && now.getTime() - info.mtimeMs > 60 * 60_000) {
        await rm(path, { force: true });
        removed++;
      }
    }
  }
  return removed;
}

/** Kennzeichen für Einträge eines Feeds, die gelöscht wurden. */
export function tombstonedHashes(db: Db, feedId: number, hashes: string[]): Set<string> {
  const found = new Set<string>();
  for (let i = 0; i < hashes.length; i += 500) {
    db.select({ hash: entryTombstones.dedupHash })
      .from(entryTombstones)
      .where(
        and(
          eq(entryTombstones.feedId, feedId),
          inArray(entryTombstones.dedupHash, hashes.slice(i, i + 500)),
        ),
      )
      .all()
      .forEach((r) => found.add(r.hash));
  }
  return found;
}
