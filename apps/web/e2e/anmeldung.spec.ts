import { expect, test } from '@playwright/test';
import { ADMIN, loginViaForm } from './helpers';

test('leitet ohne Anmeldung zur Anmeldeseite und meldet an', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('401')) errors.push(msg.text());
  });

  await page.goto('/verwaltung/kategorien');
  await expect(page).toHaveURL(/\/anmelden\?weiter=%2Fverwaltung%2Fkategorien$/);
  await expect(page).toHaveTitle('RSS Gucker');

  await loginViaForm(page, ADMIN.username, 'falsches-passwort', false);
  await expect(page.getByRole('alert')).toHaveText('Benutzername oder Passwort falsch');

  await loginViaForm(page, ADMIN.username, ADMIN.password);
  await expect(page).toHaveURL(/\/verwaltung\/kategorien$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Kategorien' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('meldet ab', async ({ page }) => {
  await page.goto('/');
  await loginViaForm(page, ADMIN.username, ADMIN.password);
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await page.goto('/verwaltung/konto');
  await page.getByRole('main').getByRole('button', { name: 'Abmelden' }).click();
  await expect(page).toHaveURL(/\/anmelden$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/anmelden$/);
});
