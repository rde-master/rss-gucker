import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sessions, users } from '../src/db/schema.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';

describe('auth', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp({ LOGIN_IP_LIMIT: '100' });
  });

  afterEach(async () => {
    await t.close();
  });

  const login = (username: string, password: string, headers: Record<string, string> = {}) =>
    t.request({ method: 'POST', url: '/api/auth/login', payload: { username, password }, headers });

  it('logs in with a secure session cookie and returns the user', async () => {
    const res = await login(ADMIN.username, ADMIN.password);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      username: 'admin',
      role: 'admin',
      settings: { fetchIntervalMinutes: 30, theme: 'auto' },
    });
    const cookie = res.cookies.find((c) => c.name === 'rssg_session')!;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
    const days = (cookie.expires!.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);

    const me = await t.request({
      method: 'GET',
      url: '/api/auth/me',
      cookie: `rssg_session=${cookie.value}`,
    });
    expect(me.json().username).toBe('admin');
  });

  it('is case-insensitive for the username', async () => {
    expect((await login('ADMIN', ADMIN.password)).statusCode).toBe(200);
  });

  it('stores only a hash of the session token', async () => {
    const cookie = await t.login(ADMIN.username, ADMIN.password);
    const token = cookie.split('=')[1]!;
    const rows = t.database.db.select().from(sessions).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(token);
    expect(rows[0]!.id).toMatch(/^[0-9a-f]{64}$/);
  });

  it('rejects wrong passwords and unknown users with the same message', async () => {
    const wrong = await login(ADMIN.username, 'falsch-falsch-falsch');
    const unknown = await login('niemand', 'falsch-falsch-falsch');
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().error).toBe(unknown.json().error);
    expect(wrong.json().error).toBe('Benutzername oder Passwort falsch');
  });

  it('locks the account after 5 failed attempts, then unlocks after the lock time', async () => {
    for (let i = 0; i < 4; i++) {
      expect((await login(ADMIN.username, 'falsch-falsch-falsch')).statusCode).toBe(401);
    }
    const fifth = await login(ADMIN.username, 'falsch-falsch-falsch');
    expect(fifth.statusCode).toBe(423);
    expect(fifth.json().error).toMatch(/gesperrt/);

    // Auch das richtige Passwort hilft während der Sperre nicht.
    expect((await login(ADMIN.username, ADMIN.password)).statusCode).toBe(423);

    const user = t.database.db.select().from(users).where(eq(users.username, 'admin')).get()!;
    const minutes = (user.lockedUntil!.getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);

    t.database.db
      .update(users)
      .set({ lockedUntil: new Date(Date.now() - 1000) })
      .where(eq(users.id, user.id))
      .run();
    expect((await login(ADMIN.username, ADMIN.password)).statusCode).toBe(200);
  });

  it('honours configurable lock settings', async () => {
    const custom = await createTestApp({ LOGIN_MAX_ATTEMPTS: '2', LOGIN_LOCK_MINUTES: '60' });
    try {
      const attempt = () =>
        custom.request({
          method: 'POST',
          url: '/api/auth/login',
          payload: { username: 'admin', password: 'x' },
        });
      expect((await attempt()).statusCode).toBe(401);
      expect((await attempt()).statusCode).toBe(423);
      const user = custom.database.db.select().from(users).get()!;
      expect((user.lockedUntil!.getTime() - Date.now()) / 60_000).toBeGreaterThan(59);
    } finally {
      await custom.close();
    }
  });

  it('rate limits login attempts per IP', async () => {
    const limited = await createTestApp({ LOGIN_IP_LIMIT: '3' });
    try {
      const attempt = () =>
        limited.request({
          method: 'POST',
          url: '/api/auth/login',
          payload: { username: 'x', password: 'y' },
        });
      for (let i = 0; i < 3; i++) expect((await attempt()).statusCode).toBe(401);
      const blocked = await attempt();
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error).toMatch(/Zu viele Anmeldeversuche/);
    } finally {
      await limited.close();
    }
  });

  it('rejects disabled accounts only after a correct password', async () => {
    const id = await t.createUser('erika');
    t.database.db.update(users).set({ disabled: true }).where(eq(users.id, id)).run();
    expect((await login('erika', 'falsch-falsch-falsch')).statusCode).toBe(401);
    const res = await login('erika', 'nutzer-passwort-123');
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toMatch(/gesperrt/);
  });

  it('requires a session for protected routes', async () => {
    expect((await t.request({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(401);
    expect((await t.request({ method: 'GET', url: '/api/feeds' })).statusCode).toBe(401);
    expect(
      (await t.request({ method: 'GET', url: '/api/auth/me', cookie: 'rssg_session=erfunden' }))
        .statusCode,
    ).toBe(401);
  });

  it('protects state-changing requests against CSRF', async () => {
    const cookie = await t.login(ADMIN.username, ADMIN.password);
    const noHeader = await t.app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: { cookie },
      payload: { name: 'X', color: '#ff0000' },
    });
    expect(noHeader.statusCode).toBe(403);
    expect(noHeader.json().code).toBe('csrf');

    const crossSite = await t.request({
      method: 'POST',
      url: '/api/categories',
      cookie,
      headers: { 'sec-fetch-site': 'cross-site' },
      payload: { name: 'X', color: '#ff0000' },
    });
    expect(crossSite.statusCode).toBe(403);

    const loginWithoutHeader = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: ADMIN,
    });
    expect(loginWithoutHeader.statusCode).toBe(403);
  });

  it('logs out and invalidates the session', async () => {
    const cookie = await t.login(ADMIN.username, ADMIN.password);
    expect((await t.request({ method: 'POST', url: '/api/auth/logout', cookie })).statusCode).toBe(
      204,
    );
    expect((await t.request({ method: 'GET', url: '/api/auth/me', cookie })).statusCode).toBe(401);
  });

  it('expires sessions and extends them on use (sliding)', async () => {
    const cookie = await t.login(ADMIN.username, ADMIN.password);
    const db = t.database.db;

    db.update(sessions)
      .set({
        lastSeenAt: new Date(Date.now() - 2 * 3600_000),
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .run();
    const renewed = await t.request({ method: 'GET', url: '/api/auth/me', cookie });
    expect(renewed.statusCode).toBe(200);
    expect(renewed.cookies.find((c) => c.name === 'rssg_session')).toBeDefined();
    const days = (db.select().from(sessions).get()!.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);

    db.update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .run();
    expect((await t.request({ method: 'GET', url: '/api/auth/me', cookie })).statusCode).toBe(401);
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });

  it('changes the own password and signs out other sessions', async () => {
    const a = await t.login(ADMIN.username, ADMIN.password);
    const b = await t.login(ADMIN.username, ADMIN.password);

    const wrong = await t.request({
      method: 'POST',
      url: '/api/auth/password',
      cookie: a,
      payload: { currentPassword: 'falsch', newPassword: 'neues-passwort-456' },
    });
    expect(wrong.statusCode).toBe(400);

    const short = await t.request({
      method: 'POST',
      url: '/api/auth/password',
      cookie: a,
      payload: { currentPassword: ADMIN.password, newPassword: 'kurz' },
    });
    expect(short.statusCode).toBe(400);
    expect(short.json().error).toMatch(/mindestens 12 Zeichen/);

    const ok = await t.request({
      method: 'POST',
      url: '/api/auth/password',
      cookie: a,
      payload: { currentPassword: ADMIN.password, newPassword: 'neues-passwort-456' },
    });
    expect(ok.statusCode).toBe(204);
    expect((await t.request({ method: 'GET', url: '/api/auth/me', cookie: a })).statusCode).toBe(
      200,
    );
    expect((await t.request({ method: 'GET', url: '/api/auth/me', cookie: b })).statusCode).toBe(
      401,
    );
    expect((await login(ADMIN.username, 'neues-passwort-456')).statusCode).toBe(200);
  });

  it('records login events', async () => {
    await login(ADMIN.username, ADMIN.password);
    await login(ADMIN.username, 'falsch-falsch-falsch');
    const types = t.database.sqlite.prepare('SELECT type FROM events ORDER BY id').all() as {
      type: string;
    }[];
    expect(types.map((e) => e.type)).toEqual(['auth.login', 'auth.login_failed']);
  });
});
