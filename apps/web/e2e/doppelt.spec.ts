import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser, uniq } from './helpers';

/** Status beider Kopien von „Wenige Eintrag 1“ (je Feed abgefragt, dort erscheinen alle). */
async function copyStates(page: Page): Promise<string[]> {
  const feeds = (await (await page.request.get('/api/feeds')).json()) as { id: number }[];
  const states: string[] = [];
  for (const feed of feeds) {
    const res = await page.request.get(`/api/entries?feedId=${feed.id}&limit=50`);
    const items = (await res.json()).items as { title: string; state: string }[];
    states.push(...items.filter((e) => e.title === 'Wenige Eintrag 1').map((e) => e.state));
  }
  return states;
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`Doppelte Beiträge (${scheme === 'light' ? 'hell' : 'dunkel'})`, () => {
    test.use({ colorScheme: scheme });

    test('Symbol zeigt, in welchen Feeds der Beitrag auch steht', async ({ page, isMobile }) => {
      await loginAsFreshUser(page);
      await addFeedViaApi(page, '/wenige.xml');
      // Zweite Quelle in einer anderen Kategorie (andere Farbe).
      await addFeedViaApi(page, '/zweitquelle.xml', uniq('Zweite'));
      await page.goto('/');

      // Der Beitrag erscheint nur einmal – als Eintrag des zuerst abgerufenen Feeds.
      const card = page.locator('article[data-entry-id]').filter({ hasText: 'Wenige Eintrag 1' });
      await expect(card).toHaveCount(1);
      await expect(card).not.toContainText('Zweitquelle');
      await expect(page.locator('article[data-entry-id]')).toHaveCount(4);
      // Rahmen abwechselnd in beiden Kategoriefarben.
      expect(await card.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain(
        'repeating-linear-gradient',
      );
      const badge = card.getByRole('button', { name: 'In 2 Feeds erschienen' });
      await expect(badge).toBeVisible();
      await expect(badge).toHaveText('2');
      // Beiträge ohne Gegenstück haben kein Symbol.
      await expect(page.getByRole('button', { name: /Feeds erschienen$/ })).toHaveCount(1);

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

      // Lesen markiert beide Kopien.
      await card.click();
      await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 1' })).toBeVisible();
      await expect.poll(() => copyStates(page)).toEqual(['read', 'read']);
    });
  });
}
