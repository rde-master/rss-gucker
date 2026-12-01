import { releaseNotes } from '@rss-gucker/shared';
import { expect, test } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser, pretendOlderVersion } from './helpers';

test('Neue Nutzer sehen kein „Was ist neu“', async ({ page }) => {
  await loginAsFreshUser(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('dialog', { name: 'Was ist neu' })).toHaveCount(0);
});

test('„Was ist neu“ erscheint einmal nach einem Update und führt zum Changelog', async ({
  page,
}) => {
  await loginAsFreshUser(page);
  await pretendOlderVersion(page);
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'Was ist neu' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(`Version ${releaseNotes[0]!.version}`)).toBeVisible();
  await expect(dialog.getByText(`Version ${releaseNotes[1]!.version}`)).toHaveCount(0);

  const saved = page.waitForResponse((r) => r.url().endsWith('/release-notes-seen') && r.ok());
  await dialog.getByRole('button', { name: 'Verstanden' }).click();
  await saved;
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(dialog).toHaveCount(0);

  // Über „Alle Versionen“ zum Changelog
  await pretendOlderVersion(page);
  await page.reload();
  await dialog.getByRole('link', { name: 'Alle Versionen' }).click();
  await expect(page).toHaveURL(/\/verwaltung\/changelog$/);
  await expect(page.getByRole('heading', { name: 'Changelog', level: 1 })).toBeVisible();
  for (const note of releaseNotes) {
    await expect(page.getByRole('heading', { name: `Version ${note.version}` })).toBeVisible();
  }
  await expect(dialog).toHaveCount(0);
});

test('Auch wenige Einträge lassen sich herausscrollen; danach erscheint der Hinweis', async ({
  page,
}) => {
  await loginAsFreshUser(page);
  await addFeedViaApi(page, '/wenige.xml');
  await page.goto('/');
  const cards = page.locator('article[data-entry-id]');
  await expect(cards).toHaveCount(4);
  await expect(page.getByText('Du bist auf dem neuesten Stand')).toHaveCount(0);

  // Ganz nach unten: alle vier Karten verlassen den Bildbereich nach oben.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  for (let i = 0; i < 4; i++) await expect(cards.nth(i)).toHaveAttribute('data-state', 'gedimmt');
  await expect(page.getByText('Du bist auf dem neuesten Stand')).toBeInViewport();

  // Nach dem Aktualisieren bleibt nur der Hinweis.
  await page.getByRole('button', { name: 'Nach neuen Einträgen sehen' }).click();
  await expect(cards).toHaveCount(0);
  await expect(page.getByText('Du bist auf dem neuesten Stand')).toBeVisible();
});
