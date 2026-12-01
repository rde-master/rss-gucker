import { expect, test } from '@playwright/test';
import { addFeedViaApi, FEED_HOST, loginAsFreshUser } from './helpers';

test.beforeEach(async ({ page }) => {
  await loginAsFreshUser(page);
});

test('Bilder kommen aus dem eigenen Speicher, das Popup zeigt den Volltext', async ({ page }) => {
  // Der Browser darf die Quelle nie direkt abrufen.
  const direct: string[] = [];
  page.on('request', (r) => {
    if (r.url().startsWith(FEED_HOST)) direct.push(r.url());
  });

  await addFeedViaApi(page, '/bilder.xml');
  await page.goto('/');
  const card = page.locator('article[data-entry-id]').filter({ hasText: 'Sonnenfinsternis' });
  // Der Hintergrund-Worker lädt Volltext und Bild; danach neu laden.
  await expect
    .poll(
      async () => {
        await page.reload();
        return card.locator('img').count();
      },
      { timeout: 20_000, intervals: [500, 1000, 2000] },
    )
    .toBe(1);
  await expect(card.locator('img')).toHaveAttribute('src', /^\/api\/images\/\d+$/);

  await card.click();
  const dialog = page.getByRole('dialog', { name: 'Sonnenfinsternis' });
  await expect(dialog.locator('img').first()).toHaveAttribute('src', /^\/api\/images\/\d+$/);
  await expect(dialog.getByText('Absatz 4 des vollständigen Artikels')).toBeVisible();
  await expect(dialog.getByText('Nur der Anriss')).toHaveCount(0);
  const loaded = await dialog
    .locator('img')
    .first()
    .evaluate((img: HTMLImageElement) => img.naturalWidth);
  expect(loaded).toBe(1200);
  expect(direct).toEqual([]);
});

test('Später lesen im Popup und per Taste s, eigene Ansicht', async ({ page }) => {
  await addFeedViaApi(page, '/wenige.xml');
  await page.goto('/');
  await page.locator('article[data-entry-id]').filter({ hasText: 'Wenige Eintrag 1' }).click();
  const dialog = page.getByRole('dialog', { name: 'Wenige Eintrag 1' });
  await dialog.getByRole('button', { name: 'Später lesen' }).click();
  await expect(dialog.getByRole('button', { name: 'Vorgemerkt' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');

  // Taste s auf dem ausgewählten Eintrag (nach dem Schließen ist Eintrag 1 fokussiert)
  await page.keyboard.press('j');
  await page.keyboard.press('s');
  await expect(
    page
      .locator('article[data-entry-id]')
      .filter({ hasText: 'Wenige Eintrag 2' })
      .locator('svg[aria-label="Später lesen"]'),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Später lesen', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Später lesen' })).toBeVisible();
  const cards = page.locator('article[data-entry-id]');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('Wenige Eintrag 2'); // zuletzt vorgemerkt zuerst

  // Aufheben: bleibt ausgegraut stehen bis zum Neuladen.
  await cards.first().focus();
  await page.keyboard.press('s');
  await expect(cards.first()).toHaveAttribute('data-state', 'gedimmt');
  await page.reload();
  await expect(page.locator('article[data-entry-id]')).toHaveCount(1);
});

test('Volltextsuche mit Hervorhebung und Filtern', async ({ page }) => {
  await addFeedViaApi(page, '/bilder.xml');
  await addFeedViaApi(page, '/wenige.xml');
  await page.goto('/');
  await expect(page.locator('article[data-entry-id]').first()).toBeVisible();
  await page.keyboard.press('/');
  await expect(page).toHaveURL(/\/suche$/);

  const input = page.getByRole('searchbox', { name: 'Suchbegriff' });
  await expect(input).toBeFocused();
  await input.fill('wenige');
  await expect(page.getByRole('status')).toHaveText('4 Treffer');
  await expect(page).toHaveURL(/q=wenige/);

  // Wortanfang im Volltext (erst nach Verarbeitung durch den Worker vorhanden)
  await input.fill('raumstationstich');
  await expect(page).toHaveURL(/q=raumstationstich/);
  await expect
    .poll(
      async () => {
        await page.reload();
        return page.getByRole('status').textContent();
      },
      { timeout: 20_000, intervals: [500, 1000, 2000] },
    )
    .toBe('1 Treffer');
  await expect(page.locator('mark')).toContainText('Raumstationstichwort');

  await input.fill('wenige');
  await page.getByRole('combobox', { name: 'Zustand' }).selectOption('Gelesen');
  await expect(page.getByRole('status')).toHaveText('Keine Treffer');
  await page.getByRole('combobox', { name: 'Zustand' }).selectOption('Ungelesen');
  await expect(page.getByRole('status')).toHaveText('4 Treffer');

  await page.getByRole('button', { name: /Wenige Eintrag 3/ }).click();
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 3' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText('3 Treffer');
});
