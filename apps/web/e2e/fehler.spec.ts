import { expect, test } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser } from './helpers';

test.beforeEach(async ({ page }) => {
  await loginAsFreshUser(page);
});

test('Serverfehler beim Laden der Einträge mit „Erneut versuchen“', async ({ page }) => {
  await addFeedViaApi(page, '/wenige.xml');
  let fail = true;
  await page.route('**/api/entries?*', (route) =>
    fail
      ? route.fulfill({ status: 500, json: { error: 'Interner Fehler', code: 'internal' } })
      : route.continue(),
  );
  await page.goto('/');
  const alert = page.getByRole('alert').filter({ hasText: 'Interner Fehler' });
  await expect(alert).toBeVisible();
  fail = false;
  await alert.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.locator('article[data-entry-id]').first()).toBeVisible();
});

test('Server nicht erreichbar: keine falsche Weiterleitung zur Anmeldung', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.abort('connectionrefused'));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Server nicht erreichbar');
  await expect(page).not.toHaveURL(/anmelden/);
  await page.unroute('**/api/auth/me');
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /Übersicht/ })).toBeVisible();
});

test('Abgelaufene Sitzung führt zur Anmeldung', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /Übersicht/ })).toBeVisible();
  await context.clearCookies();
  await page.getByRole('link', { name: 'Gelesen', exact: true }).click();
  await expect(page).toHaveURL(/\/anmelden/);
});

test('Offline-Hinweis', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /Übersicht/ })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole('status').filter({ hasText: 'Keine Verbindung' })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('Keine Verbindung')).toHaveCount(0);
});

test('Unbekannte Seite zeigt eine verständliche Meldung', async ({ page }) => {
  await page.goto('/gibt-es-nicht');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/nicht gefunden/i);
});
