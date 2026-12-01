import { releaseNotes } from '@rss-gucker/shared';
import { expect, type Page } from '@playwright/test';

export const ADMIN = { username: 'admin', password: 'e2e-admin-passwort' };
export const FEED_HOST = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 3100) + 1}`;

/** Eindeutige Kennung pro Test, damit parallele Läufe (Desktop/Mobil) sich nicht stören. */
export function uniq(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function loginViaApi(
  page: Page,
  username = ADMIN.username,
  password = ADMIN.password,
) {
  const res = await page.request.post('/api/auth/login', {
    data: { username, password },
    headers: { 'X-Requested-With': 'rss-gucker' },
  });
  expect(res.status(), await res.text()).toBe(200);
}

export async function createUserViaApi(page: Page, username: string, password: string) {
  const res = await page.request.post('/api/admin/users', {
    data: { username, password, role: 'user' },
    headers: { 'X-Requested-With': 'rss-gucker' },
  });
  expect(res.status(), await res.text()).toBe(201);
}

export async function loginViaForm(
  page: Page,
  username: string,
  password: string,
  expectSuccess = true,
) {
  await page.getByLabel('Benutzername').fill(username);
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button', { name: 'Anmelden' }).click();
  if (expectSuccess) await expect(page).not.toHaveURL(/\/anmelden/);
}

/** Legt (als Admin) einen frischen Nutzer an und meldet die Seite als dieser Nutzer an. */
export async function loginAsFreshUser(page: Page): Promise<string> {
  await loginViaApi(page);
  const username = uniq('e2e');
  await createUserViaApi(page, username, 'e2e-nutzer-passwort');
  await loginViaApi(page, username, 'e2e-nutzer-passwort');
  return username;
}

const H = { 'X-Requested-With': 'rss-gucker' };

/** Legt per API einen Feed an (optional in einer neuen Kategorie) und liefert die Kategorie-ID. */
export async function addFeedViaApi(
  page: Page,
  path: string,
  categoryName?: string,
): Promise<number> {
  let categoryId: number;
  if (categoryName) {
    const res = await page.request.post('/api/categories', {
      data: { name: categoryName, color: '#0ea5e9' },
      headers: H,
    });
    categoryId = (await res.json()).id;
  } else {
    categoryId = (await (await page.request.get('/api/categories')).json())[0].id;
  }
  const res = await page.request.post('/api/feeds', {
    data: { url: `${FEED_HOST}${path}`, categoryId },
    headers: H,
  });
  expect(res.status(), await res.text()).toBe(201);
  return categoryId;
}

export async function entryState(page: Page, title: string): Promise<string> {
  for (const state of ['unread', 'seen', 'read']) {
    const res = await page.request.get(`/api/entries?state=${state}&limit=200`);
    const items = (await res.json()).items as { title: string }[];
    if (items.some((e) => e.title === title)) return state;
  }
  return 'fehlt';
}

/** Stellt den Nutzer auf eine ältere Version zurück, als hätte er ein Update verpasst. */
export async function pretendOlderVersion(page: Page) {
  const res = await page.request.post('/api/settings/release-notes-seen', {
    headers: { 'X-Requested-With': 'rss-gucker' },
    data: { version: releaseNotes[1]!.version },
  });
  expect(res.ok()).toBe(true);
}
