import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { openDatabase, type DatabaseHandle } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import type { HttpClient } from '../src/net/http-client.js';
import { createUser, ensureInitialAdmin } from '../src/users/service.js';
import { makeTempDir, testHttpClient } from './helpers.js';

export const ADMIN = { username: 'admin', password: 'admin-passwort-123' };

export interface TestApp {
  app: FastifyInstance;
  database: DatabaseHandle;
  config: AppConfig;
  close(): Promise<void>;
  /** Anfrage mit CSRF-Header und optional Sitzungscookie. */
  request(opts: InjectOptions & { cookie?: string }): Promise<LightMyRequestResponse>;
  login(username: string, password: string): Promise<string>;
  createUser(username: string, password?: string, role?: 'admin' | 'user'): Promise<number>;
}

export async function createTestApp(
  env: Record<string, string> = {},
  http: HttpClient = testHttpClient(),
  options: { pushoverBaseUrl?: string } = {},
): Promise<TestApp> {
  const temp = makeTempDir();
  const config = loadConfig({
    DATA_DIR: temp.dir,
    LOG_LEVEL: 'silent',
    SCHEDULER_ENABLED: 'false',
    WEB_DIST_DIR: `${temp.dir}/kein-web`,
    ...env,
  });
  const database = openDatabase(temp.dir);
  await runMigrations(database, temp.dir);
  await ensureInitialAdmin(database.db, ADMIN);
  const app = await buildApp({ config, database, http, ...options });

  const request: TestApp['request'] = ({ cookie, headers, ...opts }) =>
    app.inject({
      ...opts,
      headers: {
        'x-requested-with': 'rss-gucker',
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
    });

  return {
    app,
    database,
    config,
    request,
    async login(username, password) {
      const res = await request({
        method: 'POST',
        url: '/api/auth/login',
        payload: { username, password },
      });
      if (res.statusCode !== 200)
        throw new Error(`Login fehlgeschlagen: ${res.statusCode} ${res.body}`);
      const cookie = res.cookies.find((c) => c.name === 'rssg_session')!;
      return `rssg_session=${cookie.value}`;
    },
    createUser: (username, password = 'nutzer-passwort-123', role = 'user') =>
      createUser(database.db, { username, password, role }),
    async close() {
      await app.close();
      await http.close();
      database.sqlite.close();
      temp.cleanup();
    },
  };
}
