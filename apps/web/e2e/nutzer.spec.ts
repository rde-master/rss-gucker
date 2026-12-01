import { expect, test } from '@playwright/test';
import { createUserViaApi, FEED_HOST, loginViaApi, loginViaForm, uniq } from './helpers';

test('Admin legt Nutzer an; der neue Nutzer sieht nichts vom Admin', async ({ page, browser }) => {
  await loginViaApi(page);
  // Admin hat mindestens einen Feed.
  const cats = await (await page.request.get('/api/categories')).json();
  await page.request.post('/api/feeds', {
    data: { url: `${FEED_HOST}/rss.xml?lauf=${uniq('n')}`, categoryId: cats[0].id },
    headers: { 'X-Requested-With': 'rss-gucker' },
  });

  const username = uniq('nutzer');
  await page.goto('/verwaltung/nutzer');
  await page.getByRole('button', { name: 'Nutzer anlegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nutzer anlegen' });
  await dialog.getByLabel('Benutzername').fill(username);
  await dialog.getByLabel('Anfangspasswort').fill('anfangs-passwort-1');
  await dialog.getByRole('button', { name: 'Anlegen' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('listitem').filter({ hasText: username })).toContainText('0 Feeds');

  const other = await browser.newContext();
  const userPage = await other.newPage();
  await userPage.goto('/anmelden');
  await loginViaForm(userPage, username, 'anfangs-passwort-1');
  await expect(userPage.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await expect(userPage.getByText('Du bist auf dem neuesten Stand')).toBeVisible();

  await userPage.goto('/verwaltung/feeds');
  await expect(userPage.getByText('Noch keine Feeds')).toBeVisible();
  await expect(userPage.getByRole('link', { name: 'Nutzer' })).toHaveCount(0);
  await userPage.goto('/verwaltung/kategorien');
  await expect(userPage.getByRole('listitem').filter({ hasText: 'Allgemein' })).toContainText(
    '0 Feeds',
  );
  await other.close();
});

test('Admin sperrt einen Nutzer', async ({ page }) => {
  await loginViaApi(page);
  const username = uniq('sperr');
  await createUserViaApi(page, username, 'sperr-passwort-12');
  await page.goto('/verwaltung/nutzer');
  const row = page.getByRole('listitem').filter({ hasText: username });
  await row.getByRole('button', { name: 'Sperren' }).click();
  await page
    .getByRole('dialog', { name: 'Nutzer sperren?' })
    .getByRole('button', { name: 'Sperren' })
    .click();
  await expect(row).toContainText('Gesperrt');

  const res = await page.request.post('/api/auth/login', {
    data: { username, password: 'sperr-passwort-12' },
    headers: { 'X-Requested-With': 'rss-gucker' },
  });
  expect(res.status()).toBe(403);
});

test('Farbthema wird pro Nutzer auf dem Server gespeichert', async ({ page, browser }) => {
  await loginViaApi(page);
  const username = uniq('thema');
  await createUserViaApi(page, username, 'thema-passwort-12');

  const ctx = await browser.newContext({ colorScheme: 'light' });
  const p = await ctx.newPage();
  await p.goto('/anmelden');
  await loginViaForm(p, username, 'thema-passwort-12');
  await p.goto('/verwaltung/einstellungen');
  await p.getByRole('combobox', { name: 'Farbthema' }).selectOption({ label: 'Dunkel' });
  await expect(p.locator('html')).toHaveClass(/dark/);
  await expect(p.getByText('Gespeichert.')).toBeVisible();
  await ctx.close();

  // Neues Gerät ohne lokalen Speicher: Thema kommt vom Server.
  const fresh = await browser.newContext({ colorScheme: 'light' });
  const q = await fresh.newPage();
  await q.goto('/anmelden');
  await loginViaForm(q, username, 'thema-passwort-12');
  await expect(q.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await expect(q.locator('html')).toHaveClass(/dark/);
  await fresh.close();
});
