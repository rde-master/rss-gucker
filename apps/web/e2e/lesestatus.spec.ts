import { expect, test, type Page } from '@playwright/test';
import { addFeedViaApi, entryState, loginAsFreshUser } from './helpers';

test.beforeEach(async ({ page }) => {
  await loginAsFreshUser(page);
});

const card = (page: Page, title: string) =>
  page
    .locator('article[data-entry-id]')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) });

test('Durchscrollen graut Einträge aus und entfernt sie nach dem Neuladen', async ({ page }) => {
  await addFeedViaApi(page, '/viele.xml');
  await page.goto('/');
  await expect(page.getByText('40 ungelesen')).toBeVisible();
  const first = card(page, 'Viele Eintrag 1');
  await expect(first).toHaveAttribute('data-state', 'normal');

  // Die ersten Einträge oben aus dem Bild scrollen.
  const seenRequest = page.waitForResponse((r) => r.url().endsWith('/api/entries/seen') && r.ok());
  await card(page, 'Viele Eintrag 12').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 400));
  await expect(first).toHaveAttribute('data-state', 'gedimmt');
  // Weiter unten liegende Einträge bleiben unberührt.
  await expect(card(page, 'Viele Eintrag 40')).toHaveAttribute('data-state', 'normal');
  // Ausgegraute bleiben bis zum Neuladen stehen.
  await expect(first).toBeVisible();
  await seenRequest;
  expect(await entryState(page, 'Viele Eintrag 1')).toBe('seen');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Viele Eintrag 40', exact: true })).toBeAttached();
  await expect(card(page, 'Viele Eintrag 1')).toHaveCount(0);

  await page.getByRole('link', { name: 'Gesehen', exact: true }).click();
  await expect(card(page, 'Viele Eintrag 1')).toBeVisible();
});

test('Popup setzt den Eintrag auf gelesen; navigieren und als ungelesen markieren', async ({
  page,
}) => {
  await addFeedViaApi(page, '/wenige.xml');
  await page.goto('/');
  await card(page, 'Wenige Eintrag 1').click();

  const dialog = page.getByRole('dialog', { name: 'Wenige Eintrag 1' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Text zu Wenige 1.')).toBeVisible();
  await expect.poll(() => entryState(page, 'Wenige Eintrag 1')).toBe('read');

  // Weiter mit Pfeiltaste und Schaltfläche.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Nächster Eintrag' }).click();
  const third = page.getByRole('dialog', { name: 'Wenige Eintrag 3' });
  await expect(third).toBeVisible();
  await expect.poll(() => entryState(page, 'Wenige Eintrag 3')).toBe('read');

  await third.getByRole('button', { name: 'Als ungelesen markieren' }).click();
  await expect(third.getByText('Als ungelesen markiert')).toBeVisible();
  expect(await entryState(page, 'Wenige Eintrag 3')).toBe('unread');

  await page.keyboard.press('Escape');
  await expect(third).toBeHidden();
  await expect(card(page, 'Wenige Eintrag 1')).toHaveAttribute('data-state', 'gedimmt');
  await expect(card(page, 'Wenige Eintrag 3')).toHaveAttribute('data-state', 'normal');

  await page.getByRole('link', { name: 'Gelesen', exact: true }).click();
  await expect(card(page, 'Wenige Eintrag 1')).toBeVisible();
  await expect(card(page, 'Wenige Eintrag 2')).toBeVisible();
  await expect(card(page, 'Wenige Eintrag 3')).toHaveCount(0);
});

test('Gruppierung und Darstellung umschalten und serverseitig speichern', async ({ page }) => {
  await addFeedViaApi(page, '/wenige.xml', 'Technik');
  await addFeedViaApi(page, '/viele.xml');
  await page.goto('/');

  await page.getByRole('radio', { name: 'Nach Kategorie' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Technik' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Allgemein' })).toBeVisible();
  await page.getByRole('radio', { name: 'Kacheln' }).click();
  await expect(page.getByRole('radio', { name: 'Kacheln' })).toHaveAttribute(
    'aria-checked',
    'true',
  );

  await page.reload();
  await expect(page.getByRole('radio', { name: 'Nach Kategorie' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('radio', { name: 'Kacheln' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  const settings = await (await page.request.get('/api/settings')).json();
  expect(settings).toMatchObject({ grouping: 'category', viewMode: 'tiles' });

  // Kürzel g und l schalten zurück.
  await page.keyboard.press('g');
  await page.keyboard.press('l');
  await expect(page.getByRole('radio', { name: 'Nach Datum' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('radio', { name: 'Liste' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('heading', { level: 2, name: 'Technik' })).toHaveCount(0);
});

test('Alle als gelesen markieren – pro Kategorie und insgesamt, mit Rückfrage', async ({
  page,
}) => {
  // „Allgemein“ steht als erste Kategorie oben; so muss der Test nicht scrollen
  // (Herausscrollen würde Einträge zu Recht als gesehen markieren).
  await addFeedViaApi(page, '/viele.xml');
  await addFeedViaApi(page, '/wenige.xml', 'Technik');
  await page.goto('/');
  await expect(page.getByText('44 ungelesen')).toBeVisible();

  await page.getByRole('radio', { name: 'Nach Kategorie' }).click();
  const header = page
    .locator('div')
    .filter({ has: page.getByRole('heading', { level: 2, name: 'Allgemein' }) })
    .last();
  await header.getByRole('button', { name: 'Alle als gelesen' }).click();
  const confirm = page.getByRole('dialog', {
    name: 'Kategorie „Allgemein“ als gelesen markieren?',
  });
  await expect(confirm).toContainText('40 ungelesene Einträge');
  await confirm.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(page.getByText('44 ungelesen')).toBeVisible();

  await header.getByRole('button', { name: 'Alle als gelesen' }).click();
  await confirm.getByRole('button', { name: 'Als gelesen markieren' }).click();
  await expect(page.getByText('4 ungelesen', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Allgemein' })).toHaveCount(0);
  expect(await entryState(page, 'Viele Eintrag 7')).toBe('read');

  await page.getByRole('button', { name: 'Alle als gelesen', exact: true }).first().click();
  await page
    .getByRole('dialog', { name: 'Alle als gelesen markieren?' })
    .getByRole('button', { name: 'Als gelesen markieren' })
    .click();
  await expect(page.getByText('Du bist auf dem neuesten Stand')).toBeVisible();
  expect(await entryState(page, 'Wenige Eintrag 2')).toBe('read');
});

test('Tastaturkürzel: j/k, Enter, Esc und Kürzelübersicht', async ({ page }) => {
  await addFeedViaApi(page, '/wenige.xml');
  await page.goto('/');
  await expect(card(page, 'Wenige Eintrag 1')).toBeVisible();

  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await page.keyboard.press('k');
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 2' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 1' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 1' })).toBeHidden();
  await expect(card(page, 'Wenige Eintrag 1')).toBeFocused();

  await page.keyboard.press('o');
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 1' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('?');
  const help = page.getByRole('dialog', { name: 'Tastaturkürzel' });
  await expect(help).toBeVisible();
  await expect(help).toContainText('Gruppierung umschalten');
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();

  await page.keyboard.press('/');
  await expect(page).toHaveURL(/\/suche$/);
});
