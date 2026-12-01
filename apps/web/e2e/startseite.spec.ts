import { expect, test } from '@playwright/test';

test('Startseite lädt mit Navigation und Version', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('RSS Gucker');
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible();
  if (test.info().project.name === 'desktop') {
    await expect(page.getByText('Version e2e')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('Navigation wechselt die Seite und Tiefenlinks funktionieren', async ({ page }) => {
  await page.goto('/statistik');
  await expect(page.getByRole('heading', { level: 1, name: 'Statistik' })).toBeVisible();
  await page.getByRole('link', { name: 'Gesehen' }).click();
  await expect(page).toHaveURL(/\/gesehen$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Gesehen' })).toBeVisible();
});

test('Themenumschalter setzt Dunkel und behält die Wahl nach dem Neuladen', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const html = page.locator('html');
  await expect(html).not.toHaveClass(/dark/);

  const toggle = page.getByRole('radiogroup', { name: 'Farbthema' }).first();
  await toggle.getByRole('radio', { name: 'Dunkel' }).click();
  await expect(html).toHaveClass(/dark/);

  await page.reload();
  await expect(html).toHaveClass(/dark/);
  await expect(toggle.getByRole('radio', { name: 'Dunkel' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('Auto folgt dem System', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});
