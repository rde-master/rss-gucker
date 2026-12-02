import { expect, test, type Page } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser } from './helpers';

test.beforeEach(async ({ page }) => {
  await loginAsFreshUser(page);
  await addFeedViaApi(page, '/wenige.xml');
});

const card = (page: Page, title: string) =>
  page.locator('article[data-entry-id]').filter({ hasText: title });

test('Filterregel je Feed blendet Einträge aus und zeigt sie unter „Gefiltert“', async ({
  page,
}, testInfo) => {
  await page.goto('/verwaltung/feeds');
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Feed bearbeiten' });
  await dialog.getByRole('button', { name: 'Regel hinzufügen' }).click();
  await dialog.getByLabel('Regel 1: Feld').selectOption({ label: 'Titel' });
  await dialog.getByLabel('Regel 1: Art').selectOption({ label: 'enthält' });
  await dialog.getByLabel('Regel 1: Suchtext').fill('eintrag 2');
  // Leere Zeilen werden beim Speichern verworfen.
  await dialog.getByRole('button', { name: 'Regel hinzufügen' }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('listitem').filter({ hasText: 'Wenige' });
  await expect(row).toContainText('1 Filterregel, 1 gefiltert');

  await page.goto('/');
  await expect(card(page, 'Wenige Eintrag 1')).toBeVisible();
  await expect(card(page, 'Wenige Eintrag 2')).toHaveCount(0);
  if (testInfo.project.name !== 'mobil') {
    const nav = page.getByRole('navigation', { name: 'Hauptnavigation' }).first();
    await expect(nav.getByRole('link', { name: /^Übersicht/ })).toContainText('3');
    await nav.getByRole('link', { name: /^Gefiltert/ }).click();
  } else {
    await page.goto('/mehr');
    await page.getByRole('link', { name: 'Gefiltert' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Gefiltert', level: 1 })).toBeVisible();
  await expect(card(page, 'Wenige Eintrag 2')).toBeVisible();
  await expect(card(page, 'Wenige Eintrag 2')).toContainText('Gefiltert');
  await expect(page.locator('article[data-entry-id]')).toHaveCount(1);

  // Regel entfernen: Eintrag erscheint wieder in der Übersicht.
  await page.goto('/verwaltung/feeds');
  await page.getByRole('button', { name: 'Bearbeiten' }).click();
  await expect(dialog.getByLabel('Regel 1: Suchtext')).toHaveValue('eintrag 2');
  await dialog.getByRole('button', { name: 'Regel 1 entfernen' }).click();
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).not.toContainText('gefiltert');
  await page.goto('/');
  await expect(card(page, 'Wenige Eintrag 2')).toBeVisible();
  await page.goto('/gefiltert');
  await expect(page.getByText('Nichts gefiltert')).toBeVisible();
});
