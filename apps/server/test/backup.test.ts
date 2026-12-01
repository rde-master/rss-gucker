import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackup } from '../src/cli/backup-lib.js';
import { openDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { ensureInitialAdmin } from '../src/users/service.js';
import { makeTempDir } from './helpers.js';

describe('backup', () => {
  const temps: (() => void)[] = [];
  afterEach(() => temps.splice(0).forEach((c) => c()));

  it('creates a consistent copy while the database is open and writing', async () => {
    const temp = makeTempDir();
    temps.push(temp.cleanup);
    const database = openDatabase(temp.dir);
    await runMigrations(database, temp.dir);
    await ensureInitialAdmin(database.db, { username: 'admin', password: 'admin-passwort-1' });
    // Daten liegen noch im WAL (nicht in die Hauptdatei übertragen).
    database.sqlite
      .prepare("INSERT INTO system_meta (key, value) VALUES ('probe', 'im-wal')")
      .run();

    const result = await createBackup(temp.dir);
    expect(existsSync(result.file)).toBe(true);
    // Einzeldatei ohne WAL-Begleiter – direkt für die Wiederherstellung geeignet
    expect(existsSync(`${result.file}-wal`)).toBe(false);
    expect(existsSync(`${result.file}-shm`)).toBe(false);
    const copy = new Database(result.file, { readonly: true });
    expect(copy.prepare("SELECT value FROM system_meta WHERE key = 'probe'").get()).toEqual({
      value: 'im-wal',
    });
    expect(copy.prepare('SELECT username FROM users').all()).toEqual([{ username: 'admin' }]);
    copy.close();
    database.sqlite.close();
  });

  it('keeps only the newest regular backups and never migration backups', async () => {
    const temp = makeTempDir();
    temps.push(temp.cleanup);
    const database = openDatabase(temp.dir);
    await runMigrations(database, temp.dir);
    database.sqlite.close();
    const dir = join(temp.dir, 'backups');
    mkdirSync(dir, { recursive: true });
    for (const name of ['2026-01-01_00-00-00', '2026-01-02_00-00-00', '2026-01-03_00-00-00']) {
      writeFileSync(join(dir, `rss-gucker-${name}.db`), '');
    }
    writeFileSync(join(dir, 'rss-gucker-2025-01-01_00-00-00-vor-migration.db'), 'x');
    const result = await createBackup(temp.dir, { keep: 2 });
    const left = readdirSync(dir).sort();
    expect(left).toContain('rss-gucker-2025-01-01_00-00-00-vor-migration.db');
    expect(
      left.filter((f) => !f.includes('vor-migration')),
      left.join(','),
    ).toHaveLength(2);
    expect(left).toContain(result.file.split('/').pop());
    expect(result.removed.length).toBeGreaterThan(0);
  });
});

describe('reset password', () => {
  it('sets a new password, unlocks and ends sessions', async () => {
    const { createTestApp, ADMIN } = await import('./app-helpers.js');
    const { resetPassword } = await import('../src/cli/reset-password-lib.js');
    const { users } = await import('../src/db/schema.js');
    const t = await createTestApp();
    try {
      const cookie = await t.login(ADMIN.username, ADMIN.password);
      t.database.db
        .update(users)
        .set({ disabled: true, lockedUntil: new Date(Date.now() + 3600_000) })
        .run();
      await expect(resetPassword(t.database.db, 'admin', 'kurz')).rejects.toThrow(
        /mindestens 12 Zeichen/,
      );
      await expect(resetPassword(t.database.db, 'niemand', 'neues-passwort-99')).rejects.toThrow(
        /gibt es nicht/,
      );
      await resetPassword(t.database.db, 'ADMIN', 'neues-passwort-99');
      expect((await t.request({ method: 'GET', url: '/api/auth/me', cookie })).statusCode).toBe(
        401,
      );
      expect(await t.login('admin', 'neues-passwort-99')).toMatch(/^rssg_session=/);
    } finally {
      await t.close();
    }
  });
});
