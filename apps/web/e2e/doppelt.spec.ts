import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser } from './helpers';

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Doppelte Beiträge (${scheme === 'light' ? 'hell' : 'dunkel'})`, () => {
    test.use({ colorScheme: scheme });

    test('Symbol zeigt, in welchen Feeds der Beitrag auch steht', async ({ page, isMobile }) => {
      await loginAsFreshUser(page);
      await addFeedViaApi(page, '/wenige.xml');
      await addFeedViaApi(page, '/zweitquelle.xml');
      await page.goto('/');

      const cards = page.locator('article[data-entry-id]').filter({ hasText: 'Wenige Eintrag 1' });
      await expect(cards).toHaveCount(2);
      const wenige = cards.filter({ hasNotText: 'Zweitquelle' });
      const badge = wenige.getByRole('button', { name: 'In 2 Feeds erschienen' });
      await expect(badge).toBeVisible();
      await expect(badge).toHaveText('2');
      // Beiträge ohne Gegenstück haben kein Symbol.
      await expect(page.getByRole('button', { name: /Feeds erschienen$/ })).toHaveCount(2);

      if (isMobile) await badge.tap();
      else await badge.hover();
      const tooltip = page.getByRole('tooltip');
      await expect(tooltip).toBeVisible();
      await expect(tooltip).toContainText('Auch erschienen in');
      await expect(tooltip).toContainText('Zweitquelle');
      await expect(tooltip).not.toContainText('Wenige');
      // Das Symbol öffnet nicht den Artikel.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      // Popup liegt vollständig im Bild.
      const box = (await tooltip.boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);

      await page.waitForTimeout(300);
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);

      await page.keyboard.press('Escape');
      await expect(tooltip).toHaveCount(0);
    });
  });
}
