import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/client.js';
import { DEFAULT_MIGRATIONS_DIR, runMigrations } from '../src/db/migrate.js';
import { makeTempDir } from './helpers.js';

describe('runMigrations', () => {
  let temp: ReturnType<typeof makeTempDir>;

  beforeEach(() => {
    temp = makeTempDir();
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('migrates a fresh database without a backup', async () => {
    const handle = openDatabase(temp.dir);
    const result = await runMigrations(handle, temp.dir);
    expect(result.applied).toBeGreaterThan(0);
    expect(result.backupPath).toBeNull();
    const table = handle.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'system_meta'")
      .get();
    expect(table).toBeDefined();
    expect(handle.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    handle.sqlite.close();
  });

  it('does nothing when no migration is pending', async () => {
    const handle = openDatabase(temp.dir);
    await runMigrations(handle, temp.dir);
    const second = await runMigrations(handle, temp.dir);
    expect(second).toEqual({ applied: 0, backupPath: null });
    handle.sqlite.close();
  });

  it('backs up an existing database before applying a new migration', async () => {
    const migrations = join(temp.dir, 'migrations');
    cpSync(DEFAULT_MIGRATIONS_DIR, migrations, { recursive: true });

    const handle = openDatabase(temp.dir);
    await runMigrations(handle, temp.dir, migrations);
    handle.sqlite.prepare("INSERT INTO system_meta (key, value) VALUES ('probe', 'x')").run();

    const journalPath = join(migrations, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
      entries: { idx: number; when: number; tag: string; version: string; breakpoints: boolean }[];
    };
    const last = journal.entries.at(-1)!;
    journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1000, tag: '9999_test' });
    writeFileSync(journalPath, JSON.stringify(journal));
    writeFileSync(join(migrations, '9999_test.sql'), 'CREATE TABLE `probe_table` (`id` integer);');

    const result = await runMigrations(handle, temp.dir, migrations);
    expect(result.applied).toBe(1);
    expect(result.backupPath).not.toBeNull();
    expect(existsSync(result.backupPath!)).toBe(true);
    handle.sqlite.close();

    const copy = new Database(result.backupPath!, { readonly: true });
    expect(copy.prepare("SELECT value FROM system_meta WHERE key = 'probe'").get()).toEqual({
      value: 'x',
    });
    expect(
      copy.prepare("SELECT name FROM sqlite_master WHERE name = 'probe_table'").get(),
    ).toBeUndefined();
    copy.close();
  });
});
