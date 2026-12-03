import { expect, test, type Page } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser } from './helpers';

const isOldPage = (page: Page) =>
  page.evaluate(() => (window as unknown as { alteSeite?: boolean }).alteSeite === true);

test('Offene Seite übernimmt eine neue Version, ohne beim Lesen zu stören', async ({
  page,
  context,
  baseURL,
  isMobile,
}) => {
  test.skip(isMobile, 'Ablauf nur einmal (Desktop) geprüft');
  await loginAsFreshUser(page);
  await addFeedViaApi(page, '/wenige.xml');
  await page.goto('/');
  // Erster Besuch: Der Service Worker übernimmt die Seite ohne Neuladen.
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toMatch(/\/sw\.js$/);
  await page.evaluate(() => ((window as unknown as { alteSeite: boolean }).alteSeite = true));

  // Ein Dialog ist offen: Die neue Version darf nicht dazwischenfunken.
  await page.getByRole('button', { name: 'Alle als gelesen', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: /als gelesen markieren/i });
  await expect(confirm).toBeVisible();

  // Neue Version auf dem Server (der Testserver liefert mit diesem Cookie eine geänderte sw.js).
  await page.evaluate(() =>
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      (window as unknown as { neuerWorker: boolean }).neuerWorker = true;
    }),
  );
  await context.addCookies([{ name: 'e2e-sw', value: 'neu', url: baseURL! }]);
  // Rückkehr zum Tab löst die Prüfung aus; der neue Worker übernimmt sofort.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { neuerWorker?: boolean }).neuerWorker === true),
    )
    .toBe(true);
  // Die Seite selbst lädt aber nicht neu, solange der Dialog offen ist.
  await page.waitForTimeout(500);
  expect(await isOldPage(page)).toBe(true);
  await expect(confirm).toBeVisible();

  // Dialog schließen und Ansicht wechseln: Jetzt wird die neue Version eingespielt.
  await confirm.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('link', { name: /^Gesehen/ }).click();
  await expect.poll(() => isOldPage(page).catch(() => true), { timeout: 10_000 }).toBe(false);
  await expect(page).toHaveURL(/\/gesehen$/);
  await expect(page.getByRole('heading', { level: 1, name: /^Gesehen/ })).toBeVisible();
});
