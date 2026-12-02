import { expect, test } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser } from './helpers';

const pages = [
  '/',
  '/gesehen',
  '/gelesen',
  '/spaeter',
  '/gefiltert',
  '/suche?q=wenige',
  '/verwaltung/feeds',
  '/verwaltung/kategorien',
  '/verwaltung/einstellungen',
  '/verwaltung/konto',
  '/verwaltung/api',
  '/verwaltung/nutzer',
  '/verwaltung/benachrichtigungen',
  '/verwaltung/widgets',
  '/mehr',
  '/statistik',
];

test('keine Seite ist breiter als der Bildschirm', async ({ page }) => {
  await loginAsFreshUser(page);
  await addFeedViaApi(page, '/wenige.xml');
  for (const path of pages) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    const [scrollWidth, innerWidth] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      window.innerWidth,
    ]);
    expect(scrollWidth, path).toBeLessThanOrEqual(innerWidth);
  }
});
