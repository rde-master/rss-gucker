/* eslint-disable no-console -- Kommandozeilenwerkzeug */
/**
 * Sicherung der Datenbank im laufenden Betrieb:
 *   docker exec rss-gucker node server/dist/cli/backup.js [--keep 7]
 * Die Kopie landet in <DATA_DIR>/backups/.
 */
import { loadConfig } from '../config.js';
import { createBackup } from './backup-lib.js';

const keepIndex = process.argv.indexOf('--keep');
const keep = keepIndex > 0 ? Number(process.argv[keepIndex + 1]) : undefined;
if (keep !== undefined && (!Number.isInteger(keep) || keep < 1)) {
  console.error('--keep erwartet eine ganze Zahl ab 1');
  process.exit(2);
}

try {
  const { dataDir } = loadConfig();
  const result = await createBackup(dataDir, keep ? { keep } : {});
  console.log(`Sicherung erstellt: ${result.file} (${(result.bytes / 1024 / 1024).toFixed(1)} MB)`);
  for (const f of result.removed) console.log(`Alte Sicherung entfernt: ${f}`);
} catch (error) {
  console.error(
    `Sicherung fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
}
