import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser, pretendOlderVersion } from './helpers';

/** Prüft die Seite mit axe (WCAG 2.1 A/AA) und liefert lesbare Verstöße. */
async function violations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return result.violations.map(
    (v) =>
      `${v.id}: ${v.help} → ${v.nodes
        .map((n) => n.target.join(' '))
        .slice(0, 3)
        .join(' | ')}`,
  );
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Barrierefreiheit (${scheme === 'light' ? 'hell' : 'dunkel'})`, () => {
    test.use({ colorScheme: scheme });

    test('Anmeldung', async ({ page }) => {
      await page.goto('/anmelden');
      await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });

    test('Kernabläufe', async ({ page }) => {
      await loginAsFreshUser(page);
      await addFeedViaApi(page, '/wenige.xml');
      const paths = [
        '/',
        '/gesehen',
        '/gelesen',
        '/spaeter',
        '/gefiltert',
        '/suche?q=wenige',
        '/statistik',
        '/mehr',
        '/verwaltung/feeds',
        '/verwaltung/kategorien',
        '/verwaltung/benachrichtigungen',
        '/verwaltung/widgets',
        '/verwaltung/einstellungen',
        '/verwaltung/konto',
        '/verwaltung/api',
        '/verwaltung/changelog',
        '/verwaltung/nutzer',
      ];
      for (const path of paths) {
        await page.goto(path);
        await expect(page.locator('main h1').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(await violations(page), path).toEqual([]);
      }
      await page.goto('/');
      await page.locator('article[data-entry-id]').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
      // Einblend-Animation abwarten (sonst misst axe halbtransparente Farben).
      await page.waitForTimeout(400);
      expect(await violations(page), 'Popup').toEqual([]);

      await page.goto('/verwaltung/feeds');
      await page.getByRole('button', { name: 'Bearbeiten' }).click();
      const feedDialog = page.getByRole('dialog', { name: 'Feed bearbeiten' });
      await feedDialog.getByRole('button', { name: 'Regel hinzufügen' }).click();
      await page.waitForTimeout(400);
      expect(await violations(page), 'Feed bearbeiten mit Filterregel').toEqual([]);
      await feedDialog.getByRole('button', { name: 'Abbrechen' }).click();

      await pretendOlderVersion(page);
      await page.goto('/verwaltung/feeds');
      await expect(page.getByRole('dialog', { name: 'Was ist neu' })).toBeVisible();
      await page.waitForTimeout(400);
      expect(await violations(page), 'Was ist neu').toEqual([]);
      await page.getByRole('button', { name: 'Verstanden' }).click();

      await page.goto('/');
      await expect(page.locator('article[data-entry-id]').first()).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect(page.getByText('Du bist auf dem neuesten Stand')).toBeVisible();
      await page.waitForTimeout(800);
      expect(await violations(page), 'Hinweis „neuester Stand“').toEqual([]);
    });
  });
}
