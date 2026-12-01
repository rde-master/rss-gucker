import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const database = openDatabase(config.dataDir);
  const migration = await runMigrations(database, config.dataDir);

  const app = await buildApp({ config, database });
  if (migration.applied > 0) {
    app.log.info(migration, 'Datenbankmigrationen ausgeführt');
  }

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Server wird beendet');
    await app.close();
    database.sqlite.close();
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
