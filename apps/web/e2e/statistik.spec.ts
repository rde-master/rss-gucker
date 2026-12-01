import { expect, test } from '@playwright/test';
import { addFeedViaApi, ADMIN, loginAsFreshUser, loginViaApi } from './helpers';

const H = { 'X-Requested-With': 'rss-gucker' };

test('Statistik zeigt Kennzahlen, Verlauf, Ranglisten und Gesundheit', async ({ page }) => {
  await loginAsFreshUser(page);
  await addFeedViaApi(page, '/wenige.xml', 'Technik');
  await addFeedViaApi(page, '/viele.xml');

  // 4 gelesen, 6 gesehen
  const list = (await (await page.request.get('/api/entries?state=unread&limit=200')).json())
    .items as { id: number }[];
  for (const e of list.slice(0, 4))
    await page.request.post(`/api/entries/${e.id}/read`, { headers: H });
  await page.request.post('/api/entries/seen', {
    data: { ids: list.slice(4, 10).map((e) => e.id) },
    headers: H,
  });

  await page.goto('/statistik');
  await expect(page.getByRole('heading', { level: 1, name: 'Statistik' })).toBeVisible();
  const tile = (label: string) => page.getByRole('group', { name: label });
  await expect(tile('Ungelesen jetzt')).toContainText('34');
  await expect(tile('Neue Einträge')).toContainText('44');
  await expect(tile('Lesequote')).toContainText('9 %');

  const outcome = page.getByRole('img', { name: 'Gelesen 4, Nur gesehen 6, Nie angesehen 34' });
  await expect(outcome).toBeVisible();

  await expect(
    page.getByRole('img', { name: 'Abgerufen, gesehen und gelesen pro Tag' }),
  ).toBeVisible();
  await page.getByText('Als Tabelle anzeigen').click();
  const todayRow = page.locator('details table tbody tr').first();
  await expect(todayRow.locator('td')).toHaveText([/.+/, '44', '6', '4']);

  const feeds = page.getByRole('region', { name: 'Feeds' });
  await expect(feeds.getByRole('row').nth(1)).toContainText('Viele');
  await feeds.getByRole('radio', { name: 'Nach Lesequote' }).click();
  await expect(feeds.getByRole('row').nth(1)).toContainText('Wenige'); // 2 von 4 gelesen = 50 %

  await expect(
    page.getByRole('img', { name: 'Gelesene Einträge nach Wochentag und Uhrzeit' }),
  ).toBeVisible();
  await expect(page.getByText('Höchstwert: 4 gelesen je Stunde')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Feed-Gesundheit' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'System (alle Nutzer)' })).toHaveCount(0);

  await page.getByRole('radio', { name: '7 Tage' }).click();
  await expect(tile('Neue Einträge')).toContainText('im Zeitraum (7 Tage)');
});

test('Admins sehen zusätzlich Systemwerte', async ({ page }) => {
  await loginViaApi(page, ADMIN.username, ADMIN.password);
  await page.goto('/statistik');
  const system = page.getByRole('region', { name: 'System (alle Nutzer)' });
  await expect(system).toBeVisible();
  await expect(system).toContainText('Datenbank');
  await expect(system).toContainText('Nutzer');
});
