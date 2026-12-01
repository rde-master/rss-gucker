import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import type { DatabaseHandle } from './client.js';

export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('../../drizzle', import.meta.url));

interface Journal {
  entries: { tag: string; when: number }[];
}

export interface MigrationResult {
  applied: number;
  backupPath: string | null;
}

function readJournal(migrationsDir: string): Journal {
  return JSON.parse(readFileSync(join(migrationsDir, 'meta', '_journal.json'), 'utf8')) as Journal;
}

function lastAppliedAt(handle: DatabaseHandle): number | null {
  const table = handle.sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  if (!table) return null;
  const row = handle.sqlite
    .prepare('SELECT MAX(created_at) AS last FROM __drizzle_migrations')
    .get() as { last: number | null };
  return row.last;
}

function hasUserTables(handle: DatabaseHandle): boolean {
  const row = handle.sqlite
    .prepare(
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    )
    .get() as { n: number };
  return row.n > 0;
}

function timestamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

/**
 * Führt ausstehende Migrationen aus. Enthält die Datenbank bereits Daten,
 * wird vorher eine Sicherungskopie unter `<dataDir>/backups` angelegt.
 */
export async function runMigrations(
  handle: DatabaseHandle,
  dataDir: string,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<MigrationResult> {
  const journal = readJournal(migrationsDir);
  const last = lastAppliedAt(handle);
  const pending = journal.entries.filter((entry) => last === null || entry.when > last);
  if (pending.length === 0) return { applied: 0, backupPath: null };

  let backupPath: string | null = null;
  if (hasUserTables(handle)) {
    const backupDir = join(dataDir, 'backups');
    mkdirSync(backupDir, { recursive: true });
    backupPath = join(backupDir, `rss-gucker-${timestamp(new Date())}-vor-migration.db`);
    await handle.sqlite.backup(backupPath);
  }

  migrate(handle.db, { migrationsFolder: migrationsDir });
  return { applied: pending.length, backupPath };
}
