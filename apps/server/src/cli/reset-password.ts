/* eslint-disable no-console -- Kommandozeilenwerkzeug */
/**
 * Notfall: Passwort eines Nutzers zurücksetzen (z. B. wenn der einzige Admin es vergessen hat).
 * Bei angehaltenem App-Container ausführen:
 *   docker compose run --rm -e RESET_USER=admin -e RESET_PASSWORD='…' rss-gucker node server/dist/cli/reset-password.js
 */
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { resetPassword } from './reset-password-lib.js';

const username = process.env.RESET_USER?.trim();
const password = process.env.RESET_PASSWORD;
if (!username || !password) {
  console.error('RESET_USER und RESET_PASSWORD setzen.');
  process.exit(2);
}

const { dataDir } = loadConfig();
const database = openDatabase(dataDir);
try {
  await runMigrations(database, dataDir);
  await resetPassword(database.db, username, password);
  console.log(`Passwort für „${username}“ zurückgesetzt, Konto entsperrt, Sitzungen beendet.`);
} catch (error) {
  console.error(`Fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  database.sqlite.close();
}
