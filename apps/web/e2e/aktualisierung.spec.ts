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
  // Beim ersten Besuch übernimmt der Service Worker die Seite erst nach dem Neuladen.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL))
    .toMatch(/\/sw\.js$/);

  // Ein Dialog ist offen: Die neue Version darf nicht dazwischenfunken.
  await page.getByRole('button', { name: 'Alle als gelesen', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: /als gelesen markieren/i });
  await expect(confirm).toBeVisible();
  await page.evaluate(() => ((window as unknown as { alteSeite: boolean }).alteSeite = true));

  // Neue Version auf dem Server (der Testserver liefert mit diesem Cookie eine geänderte sw.js).
  await context.addCookies([{ name: 'e2e-sw', value: 'neu', url: baseURL! }]);
  // Rückkehr zum Tab löst die Prüfung aus.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect
    .poll(() =>
      page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
    )
    .toBe(true);
  await page.waitForTimeout(500);
  expect(await isOldPage(page)).toBe(true);
  await expect(confirm).toBeVisible();

  // Dialog schließen und Ansicht wechseln: Jetzt wird die neue Version eingespielt.
  await confirm.getByRole('button', { name: 'Abbrechen' }).click();
  await page.getByRole('link', { name: /^Gesehen/ }).click();
  await expect.poll(() => isOldPage(page).catch(() => true)).toBe(false);
  await expect(page).toHaveURL(/\/gesehen$/);
  await expect
    .poll(() =>
      page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
    )
    .toBe(false);
});
