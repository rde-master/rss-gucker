import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { categories, entries, feeds, sessions, settings } from '../src/db/schema.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';

describe('admin user management', () => {
  let t: TestApp;
  let admin: string;

  beforeEach(async () => {
    t = await createTestApp();
    admin = await t.login(ADMIN.username, ADMIN.password);
  });

  afterEach(async () => {
    await t.close();
  });

  const api = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    payload?: object,
    cookie = admin,
  ) => t.request({ method, url, cookie, ...(payload ? { payload } : {}) });

  it('creates users with settings and the default category', async () => {
    const res = await api('POST', '/api/admin/users', {
      username: 'erika',
      password: 'erika-passwort-1',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      username: 'erika',
      role: 'user',
      disabled: false,
      feedCount: 0,
    });
    const id = res.json().id as number;
    const cats = t.database.db
      .select()
      .from(categories)
      .all()
      .filter((c) => c.userId === id);
    expect(cats.map((c) => [c.name, c.color])).toEqual([['Allgemein', '#64748b']]);
    expect(
      t.database.db
        .select()
        .from(settings)
        .all()
        .some((s) => s.userId === id),
    ).toBe(true);

    const cookie = await t.login('erika', 'erika-passwort-1');
    expect((await api('GET', '/api/auth/me', undefined, cookie)).json().role).toBe('user');
  });

  it('validates new users', async () => {
    const dup = await api('POST', '/api/admin/users', {
      username: 'ADMIN',
      password: 'irgendwas-langes',
    });
    expect(dup.statusCode).toBe(409);
    const bad = await api('POST', '/api/admin/users', {
      username: 'a b',
      password: 'irgendwas-langes',
    });
    expect(bad.statusCode).toBe(400);
    const short = await api('POST', '/api/admin/users', { username: 'neu', password: 'kurz' });
    expect(short.json().error).toMatch(/mindestens 12 Zeichen/);
  });

  it('forbids user management for non-admins', async () => {
    await t.createUser('erika');
    const cookie = await t.login('erika', 'nutzer-passwort-123');
    expect((await api('GET', '/api/admin/users', undefined, cookie)).statusCode).toBe(403);
    expect(
      (await api('POST', '/api/admin/users', { username: 'x', password: 'xxxxxxxxxxxxx' }, cookie))
        .statusCode,
    ).toBe(403);
  });

  it('disables a user, ends their sessions and can enable them again', async () => {
    const id = await t.createUser('erika');
    const cookie = await t.login('erika', 'nutzer-passwort-123');
    expect((await api('PATCH', `/api/admin/users/${id}`, { disabled: true })).json().disabled).toBe(
      true,
    );
    expect((await api('GET', '/api/auth/me', undefined, cookie)).statusCode).toBe(401);
    expect(
      (
        await t.request({
          method: 'POST',
          url: '/api/auth/login',
          payload: { username: 'erika', password: 'nutzer-passwort-123' },
        })
      ).statusCode,
    ).toBe(403);
    await api('PATCH', `/api/admin/users/${id}`, { disabled: false });
    expect(await t.login('erika', 'nutzer-passwort-123')).toMatch(/^rssg_session=/);
  });

  it('resets a password and signs the user out', async () => {
    const id = await t.createUser('erika');
    const cookie = await t.login('erika', 'nutzer-passwort-123');
    expect(
      (await api('POST', `/api/admin/users/${id}/password`, { password: 'zurueckgesetzt-1' }))
        .statusCode,
    ).toBe(204);
    expect((await api('GET', '/api/auth/me', undefined, cookie)).statusCode).toBe(401);
    expect(await t.login('erika', 'zurueckgesetzt-1')).toMatch(/^rssg_session=/);
  });

  it('changes roles', async () => {
    const id = await t.createUser('erika');
    expect((await api('PATCH', `/api/admin/users/${id}`, { role: 'admin' })).json().role).toBe(
      'admin',
    );
    const cookie = await t.login('erika', 'nutzer-passwort-123');
    expect((await api('GET', '/api/admin/users', undefined, cookie)).statusCode).toBe(200);
  });

  it('protects the own account and the last active admin', async () => {
    const me = (await api('GET', '/api/auth/me')).json().id as number;
    expect((await api('PATCH', `/api/admin/users/${me}`, { disabled: true })).statusCode).toBe(400);
    expect((await api('PATCH', `/api/admin/users/${me}`, { role: 'user' })).statusCode).toBe(400);
    expect((await api('DELETE', `/api/admin/users/${me}`)).statusCode).toBe(400);

    // Zweiter Admin stuft den ersten herab: erlaubt, solange einer übrig bleibt.
    const second = await t.createUser('zweit', 'zweit-passwort-1', 'admin');
    const cookie2 = await t.login('zweit', 'zweit-passwort-1');
    expect(
      (await api('PATCH', `/api/admin/users/${me}`, { role: 'user' }, cookie2)).statusCode,
    ).toBe(200);
    // Jetzt ist „zweit“ der letzte Admin und kann von niemandem mehr herabgestuft werden.
    const res = await api('PATCH', `/api/admin/users/${second}`, { role: 'user' }, cookie2);
    expect(res.statusCode).toBe(400);
  });

  it('deletes a user with all their data', async () => {
    const id = await t.createUser('erika');
    const db = t.database.db;
    const cat = db
      .select()
      .from(categories)
      .all()
      .find((c) => c.userId === id)!;
    const feed = db
      .insert(feeds)
      .values({ userId: id, categoryId: cat.id, url: 'https://x.example/feed', title: 'X' })
      .returning()
      .get();
    db.insert(entries)
      .values({ userId: id, feedId: feed.id, dedupHash: 'h', title: 'E', fetchedAt: new Date() })
      .run();
    await t.login('erika', 'nutzer-passwort-123');

    expect((await api('DELETE', `/api/admin/users/${id}`)).statusCode).toBe(204);
    expect(db.select().from(feeds).all()).toHaveLength(0);
    expect(db.select().from(entries).all()).toHaveLength(0);
    expect(
      db
        .select()
        .from(categories)
        .all()
        .filter((c) => c.userId === id),
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(sessions)
        .all()
        .filter((s) => s.userId === id),
    ).toHaveLength(0);
    expect(
      (await api('GET', '/api/admin/users')).json().map((u: { username: string }) => u.username),
    ).toEqual(['admin']);
  });
});
