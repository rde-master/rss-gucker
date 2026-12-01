import { expect, test } from '@playwright/test';
import { FEED_HOST, loginAsFreshUser, uniq } from './helpers';

// Jeder Test mit eigenem Nutzer: Feeds sind pro Nutzer eindeutig, parallele Läufe stören sich so nicht.
test.beforeEach(async ({ page }) => {
  await loginAsFreshUser(page);
});

test('Feed über die Website-Adresse finden, anlegen und Einträge sehen', async ({ page }) => {
  const category = uniq('Kat');
  await page.goto('/verwaltung/kategorien');
  await page.getByLabel('Neue Kategorie').fill(category);
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: category })).toContainText('0 Feeds');

  await page.getByRole('link', { name: 'Feeds' }).click();
  await page.getByRole('button', { name: 'Feed hinzufügen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Feed hinzufügen' });
  // Eindeutige Adresse je Lauf (der Testserver ignoriert die Abfrage).
  await dialog
    .getByLabel('Adresse der Website oder des Feeds')
    .fill(`${FEED_HOST}/blog?lauf=${category}`);
  await dialog.getByRole('button', { name: 'Suchen' }).click();
  await expect(dialog.getByText('2 Feeds gefunden – bitte wählen')).toBeVisible();
  await expect(dialog.getByText('Beispiel-Blog')).toBeVisible();
  await expect(dialog.getByText('Atom-Nachrichten')).toBeVisible();

  await dialog.getByRole('radio').nth(1).check();
  await dialog.getByLabel('Kategorie').selectOption({ label: category });
  const title = uniq('Atom');
  await dialog.getByLabel('Eigener Titel (optional)').fill(title);
  await dialog.getByRole('button', { name: 'Hinzufügen' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('listitem').filter({ hasText: title });
  await expect(row).toContainText('OK');
  await expect(row).toContainText('2 Einträge');

  await page.getByRole('link', { name: 'Übersicht', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Erste Meldung', exact: true })).toBeVisible();
});

test('private Adressen werden abgelehnt', async ({ page }) => {
  await page.goto('/verwaltung/feeds');
  await page.getByRole('button', { name: 'Feed hinzufügen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Feed hinzufügen' });
  for (const url of [
    'http://192.168.1.1/feed',
    'http://localhost:3100/',
    'http://169.254.169.254/',
  ]) {
    await dialog.getByLabel('Adresse der Website oder des Feeds').fill(url);
    await dialog.getByRole('button', { name: 'Suchen' }).click();
    await expect(dialog.getByRole('alert')).toContainText('nicht erlaubt');
  }
});

test('Feed pausieren, bearbeiten und löschen', async ({ page }) => {
  const res = await page.request.post('/api/feeds', {
    data: {
      url: `${FEED_HOST}/rss.xml?lauf=${uniq('r')}`,
      categoryId: (await (await page.request.get('/api/categories')).json())[0].id,
    },
    headers: { 'X-Requested-With': 'rss-gucker' },
  });
  expect(res.status()).toBe(201);
  const feed = await res.json();
  const title = uniq('Blog');

  await page.goto('/verwaltung/feeds');
  const row = page.getByRole('listitem').filter({ hasText: feed.url });
  await row.getByRole('button', { name: 'Bearbeiten' }).click();
  const dialog = page.getByRole('dialog', { name: 'Feed bearbeiten' });
  await dialog.getByLabel('Titel').fill(title);
  await dialog.getByLabel('Abrufintervall').selectOption({ label: 'alle 2 Std.' });
  await dialog.getByRole('button', { name: 'Speichern' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText(title);
  await expect(row).toContainText('alle 2 Std.');

  await row.getByRole('button', { name: 'Pausieren' }).click();
  await expect(row).toContainText('Pausiert');
  await row.getByRole('button', { name: 'Fortsetzen' }).click();
  await expect(row).toContainText('OK');

  await row.getByRole('button', { name: 'Löschen' }).click();
  await page
    .getByRole('dialog', { name: 'Feed löschen?' })
    .getByRole('button', { name: 'Löschen' })
    .click();
  await expect(row).toBeHidden();
});
