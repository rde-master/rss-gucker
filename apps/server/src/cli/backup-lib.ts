import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

export const BACKUP_PREFIX = 'rss-gucker-';

function timestamp(d = new Date()): string {
  return d.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
}

/**
 * Erstellt mit der Online-Sicherung von SQLite eine konsistente Kopie – auch während
 * die App läuft (WAL). Entfernt danach ältere Sicherungen über `keep` hinaus.
 */
export async function createBackup(dataDir: string, options: { keep?: number; dir?: string } = {}) {
  const source = join(dataDir, 'rss-gucker.db');
  const dir = options.dir ?? join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `${BACKUP_PREFIX}${timestamp()}.db`);
  const db = new Database(source, { readonly: true, fileMustExist: true });
  try {
    await db.backup(target);
  } finally {
    db.close();
  }
  // Als eigenständige Einzeldatei ablegen (ohne -wal/-shm) und auf Unversehrtheit prüfen.
  const check = new Database(target);
  try {
    check.pragma('journal_mode = DELETE');
    const result = check.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw new Error(`Sicherung beschädigt: ${String(result)}`);
  } finally {
    check.close();
  }
  const removed: string[] = [];
  if (options.keep && options.keep > 0) {
    // Nur regelmäßige Sicherungen ausdünnen, nicht die vor Migrationen.
    const regular = readdirSync(dir)
      .filter(
        (f) => f.startsWith(BACKUP_PREFIX) && f.endsWith('.db') && !f.includes('vor-migration'),
      )
      .sort()
      .reverse();
    for (const f of regular.slice(options.keep)) {
      rmSync(join(dir, f), { force: true });
      removed.push(f);
    }
  }
  return { file: target, bytes: statSync(target).size, removed };
}
