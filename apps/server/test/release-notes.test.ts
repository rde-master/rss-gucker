import { latestReleaseNotesVersion, releaseNotes } from '@rss-gucker/shared';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settings } from '../src/db/schema.js';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';

describe('release notes seen state', () => {
  let t: TestApp;
  let cookie: string;

  beforeEach(async () => {
    t = await createTestApp();
    cookie = await t.login(ADMIN.username, ADMIN.password);
  });
  afterEach(() => t.close());

  const me = async (c = cookie) =>
    (await t.request({ method: 'GET', url: '/api/auth/me', cookie: c })).json();
  const markSeen = (version: unknown, c = cookie) =>
    t.request({
      method: 'POST',
      url: '/api/settings/release-notes-seen',
      cookie: c,
      payload: { version },
    });

  it('starts new users at the newest version', async () => {
    expect((await me()).settings.releaseNotesSeen).toBe(latestReleaseNotesVersion);
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    expect((await me(b)).settings.releaseNotesSeen).toBe(latestReleaseNotesVersion);
  });

  it('keeps null for users from before the feature and stores the seen version per user', async () => {
    t.database.db
      .update(settings)
      .set({ releaseNotesSeen: null })
      .where(eq(settings.userId, 1))
      .run();
    expect((await me()).settings.releaseNotesSeen).toBeNull();

    const older = releaseNotes[1]!.version;
    const res = await markSeen(older);
    expect(res.statusCode).toBe(200);
    expect(res.json().releaseNotesSeen).toBe(older);
    expect((await me()).settings.releaseNotesSeen).toBe(older);

    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    expect((await me(b)).settings.releaseNotesSeen).toBe(latestReleaseNotesVersion);
  });

  it('rejects unknown versions, missing csrf header and anonymous requests', async () => {
    for (const bad of ['9.9.9', 'abc', 3, '']) {
      expect((await markSeen(bad)).statusCode, String(bad)).toBe(400);
    }
    const anon = await t.request({
      method: 'POST',
      url: '/api/settings/release-notes-seen',
      payload: { version: latestReleaseNotesVersion },
    });
    expect(anon.statusCode).toBe(401);
  });
});
