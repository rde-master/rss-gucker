import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { ensureInitialAdmin } from '../src/users/service.js';
import { ADMIN } from './app-helpers.js';
import { makeTempDir } from './helpers.js';

/**
 * Prüfungen gegen PLAN.md Abschnitt 6, die nicht schon in den Fachtests stecken:
 * Sicherheits-Header, keine Geheimnisse in Protokollen, Proxy-Vertrauen.
 */
describe('security (PLAN.md section 6)', () => {
  const cleanups: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const c of cleanups.splice(0)) await c();
  });

  async function start(env: Record<string, string> = {}) {
    const temp = makeTempDir();
    const log: string[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk: Buffer) => log.push(chunk.toString()));
    const config = loadConfig({
      DATA_DIR: temp.dir,
      LOG_LEVEL: 'trace',
      SCHEDULER_ENABLED: 'false',
      WEB_DIST_DIR: `${temp.dir}/web`,
      ...env,
    });
    const database = openDatabase(temp.dir);
    await runMigrations(database, temp.dir);
    await ensureInitialAdmin(database.db, ADMIN);
    const app = await buildApp({ config, database, logStream: stream });
    cleanups.push(async () => {
      await app.close();
      database.sqlite.close();
      temp.cleanup();
    });
    const csrf = { 'x-requested-with': 'rss-gucker' };
    return { app, log, csrf };
  }

  it('sends strict security headers', async () => {
    const { app } = await start();
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    const h = res.headers;
    expect(h['content-security-policy']).toContain("script-src 'self'");
    expect(h['content-security-policy']).toContain("img-src 'self' data:");
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['content-security-policy']).toContain("object-src 'none'");
    expect(h['content-security-policy']).not.toContain('unsafe-inline');
    expect(h['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['referrer-policy']).toBe('no-referrer');
    expect(h['x-powered-by']).toBeUndefined();
  });

  it('never writes passwords, session tokens or api tokens to the log', async () => {
    const { app, log, csrf } = await start();
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: csrf,
      payload: ADMIN,
    });
    const session = login.cookies.find((c) => c.name === 'rssg_session')!.value;
    const cookie = `rssg_session=${session}`;
    const token = (
      await app.inject({ method: 'POST', url: '/api/tokens/api', headers: { ...csrf, cookie } })
    ).json().token as string;
    const widget = (
      await app.inject({ method: 'POST', url: '/api/tokens/widget', headers: { ...csrf, cookie } })
    ).json().token as string;
    await app.inject({
      method: 'GET',
      url: '/api/v1/feeds',
      headers: { authorization: `Bearer ${token}` },
    });
    await app.inject({
      method: 'GET',
      url: '/api/widget/1',
      headers: { authorization: `Bearer ${widget}` },
    });
    await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: csrf,
      payload: { username: 'admin', password: 'falsches-passwort-xyz' },
    });
    await app.inject({
      method: 'PATCH',
      url: '/api/notifications/settings',
      headers: { ...csrf, cookie },
      payload: { pushoverUserKey: 'u'.repeat(30), pushoverAppToken: 'p'.repeat(30) },
    });

    const text = log.join('');
    expect(text.length).toBeGreaterThan(1000); // es wurde tatsächlich protokolliert
    for (const secret of [
      ADMIN.password,
      'falsches-passwort-xyz',
      session,
      token,
      widget,
      'p'.repeat(30),
    ]) {
      expect(text, secret.slice(0, 12)).not.toContain(secret);
    }
  });

  it('trusts X-Forwarded-For only from the configured proxy', async () => {
    const untrusted = await start({ LOGIN_IP_LIMIT: '2' });
    const tryLogin = (app: typeof untrusted.app, ip: string, remoteAddress: string) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        remoteAddress,
        headers: { ...untrusted.csrf, 'x-forwarded-for': ip },
        payload: { username: 'x', password: 'y' },
      });
    // Ohne TRUST_PROXY zählt die echte Adresse – gefälschte Header helfen nicht.
    expect((await tryLogin(untrusted.app, '1.1.1.1', '10.0.0.9')).statusCode).toBe(401);
    expect((await tryLogin(untrusted.app, '2.2.2.2', '10.0.0.9')).statusCode).toBe(401);
    expect((await tryLogin(untrusted.app, '3.3.3.3', '10.0.0.9')).statusCode).toBe(429);

    // Mit TRUST_PROXY gilt die Client-Adresse aus dem Header des Proxys.
    const trusted = await start({ LOGIN_IP_LIMIT: '2', TRUST_PROXY: '10.0.0.9' });
    expect((await tryLogin(trusted.app, '1.1.1.1', '10.0.0.9')).statusCode).toBe(401);
    expect((await tryLogin(trusted.app, '1.1.1.1', '10.0.0.9')).statusCode).toBe(401);
    expect((await tryLogin(trusted.app, '1.1.1.1', '10.0.0.9')).statusCode).toBe(429);
    expect((await tryLogin(trusted.app, '2.2.2.2', '10.0.0.9')).statusCode).toBe(401);
    // Ein anderer Absender darf die Adresse nicht vorgeben.
    expect((await tryLogin(trusted.app, '4.4.4.4', '10.0.0.77')).statusCode).toBe(401);
    expect((await tryLogin(trusted.app, '5.5.5.5', '10.0.0.77')).statusCode).toBe(401);
    expect((await tryLogin(trusted.app, '6.6.6.6', '10.0.0.77')).statusCode).toBe(429);
  });

  it('rejects oversized request bodies', async () => {
    const { app, csrf } = await start();
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { ...csrf, 'content-type': 'application/json' },
      payload: JSON.stringify({ username: 'x', password: 'y'.repeat(2 * 1024 * 1024) }),
    });
    expect(res.statusCode).toBe(413);
  });
});
