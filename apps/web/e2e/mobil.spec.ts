import { expect, test } from '@playwright/test';
import { addFeedViaApi, FEED_HOST, loginAsFreshUser, uniq } from './helpers';

test.beforeEach(async ({ page }) => {
  await loginAsFreshUser(page);
});

test('Pushover einrichten und Testnachricht senden', async ({ page, request }) => {
  const userKey = uniq('u').replace('-', '').padEnd(30, 'u').slice(0, 30);
  await page.goto('/verwaltung/benachrichtigungen');
  await expect(page.getByText('Nicht eingerichtet')).toBeVisible();
  await page.getByLabel('Nutzerschlüssel').fill(userKey);
  await page.getByLabel('App-Token').fill('a'.repeat(30));
  await page.getByRole('button', { name: 'Speichern' }).click();
  await expect(page.getByText('Eingerichtet', { exact: true })).toBeVisible();
  await expect(page.getByLabel('App-Token')).toHaveValue('');

  await page.getByRole('button', { name: 'Testnachricht senden' }).click();
  await expect(page.getByText('Testnachricht gesendet.')).toBeVisible();
  const log = (await (await request.get(`${FEED_HOST}/pushover-log`)).json()) as Record<
    string,
    string
  >[];
  expect(log.find((m) => m.user === userKey)).toMatchObject({
    title: 'RSS Gucker',
    token: 'a'.repeat(30),
  });
  await expect(page.getByRole('listitem').filter({ hasText: 'RSS Gucker' }).first()).toContainText(
    'gesendet',
  );

  // Ungültiges Token: Fehler wird angezeigt
  await page.getByLabel('App-Token').fill('f'.repeat(30));
  await page.getByRole('button', { name: 'Speichern' }).click();
  await page.getByRole('button', { name: 'Testnachricht senden' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Pushover lehnt ab: application token is invalid',
  );

  await page.getByLabel('Stichwörter (eines je Zeile)').fill('Rakete\nMond');
  await page.getByLabel('Bei hoher KI-Relevanz benachrichtigen').check();
  await expect(page.getByLabel('Schwellwert', { exact: true })).toBeVisible();
  const settings = await (await page.request.get('/api/notifications/settings')).json();
  expect(settings).toMatchObject({
    keywords: 'Rakete\nMond',
    aiEnabled: true,
    pushoverAppTokenSet: true,
  });
});

test('Widget anlegen: Vorschau, Skript und Zähler stimmen überein', async ({
  page,
  playwright,
  baseURL,
}) => {
  await addFeedViaApi(page, '/wenige.xml', 'Technik');
  await addFeedViaApi(page, '/viele.xml');

  await page.goto('/verwaltung/widgets');
  await page.getByRole('button', { name: 'Token erzeugen' }).click();
  const token = (await page.getByTestId('widget-token').textContent())!;
  expect(token).toMatch(/^rssg_wid_/);

  await page.getByLabel('Name (nur zur Unterscheidung)').fill('Technik-Zähler');
  await page.getByLabel('Zählt').selectOption('category');
  await page.getByLabel('Kategorie', { exact: true }).selectOption({ label: 'Technik' });
  await page.getByLabel('Beschriftung').fill('Technik');
  await page.getByLabel('Größe').selectOption('medium');
  await page.getByRole('button', { name: 'Widget anlegen' }).click();

  const preview = page.getByRole('img', { name: /^Vorschau: Technik, 4 ungelesen$/ });
  await expect(preview).toBeVisible();
  const script = await page.locator('pre code').textContent();
  expect(script).toContain(token);
  expect(script).toMatch(/"url": "http:\/\/localhost:\d+\/api\/widget\/\d+"/);
  expect(script).toContain('"size": "medium"');
  const widgetUrl = /"url": "([^"]+)"/.exec(script!)![1]!;

  // Das Skript ruft genau diesen Endpunkt mit dem Widget-Token auf.
  const client = await playwright.request.newContext({ baseURL: baseURL! });
  const res = await client.get(widgetUrl, { headers: { Authorization: `Bearer ${token}` } });
  expect(await res.json()).toMatchObject({ count: 4, label: 'Technik', filterName: 'Technik' });
  expect((await client.get(widgetUrl)).status()).toBe(401);
  expect(
    (
      await client.get('/api/v1/entries', { headers: { Authorization: `Bearer ${token}` } })
    ).status(),
  ).toBe(401);
  await client.dispose();
});

test('PWA: Manifest, Symbole und Service Worker', async ({ page, browserName }) => {
  await page.goto('/');
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  const manifest = await (await page.request.get(manifestHref!)).json();
  expect(manifest).toMatchObject({
    name: 'RSS Gucker',
    display: 'standalone',
    start_url: '/',
    lang: 'de',
  });
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  );
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const icon of [
    ...manifest.icons.map((i: { src: string }) => i.src),
    '/icons/apple-touch-icon.png',
  ]) {
    const res = await page.request.get(icon);
    expect(res.status(), icon).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
  }
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    'href',
    '/icons/apple-touch-icon.png',
  );
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    'content',
    'yes',
  );

  test.skip(browserName !== 'chromium', 'Service Worker nur in Chromium geprüft');
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(scope).toMatch(/\/$/);
  // API-Antworten werden nicht vom Service Worker beantwortet.
  const fromSw = await page.evaluate(async () => {
    const res = await fetch('/api/health');
    return res.headers.get('x-powered-by-sw') ?? (await res.json()).status;
  });
  expect(fromSw).toBe('ok');
});

test('Mobil: untere Leiste und Wischen im Popup', async ({ page, isMobile }) => {
  await addFeedViaApi(page, '/wenige.xml');
  await page.goto('/');
  const tabBar = page.locator('nav[aria-label="Hauptnavigation"]:visible');
  if (!isMobile) {
    await expect(page.locator('aside')).toBeVisible();
    return;
  }
  await expect(page.locator('aside')).toBeHidden();
  await expect(tabBar.getByRole('link')).toHaveText([
    /Übersicht/,
    'Gesehen',
    'Gelesen',
    'Später lesen',
    'Suche',
  ]);
  await page.getByRole('link', { name: 'Mehr' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mehr' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Widgets' })).toBeVisible();

  await page.goto('/');
  await page.locator('article[data-entry-id]').filter({ hasText: 'Wenige Eintrag 2' }).click();
  const dialog = page.getByRole('dialog', { name: 'Wenige Eintrag 2' });
  await expect(dialog).toBeVisible();
  const box = (await dialog.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 1); // Vollbild

  const swipe = async (from: number, to: number) => {
    await page
      .getByRole('dialog')
      .locator('article')
      .evaluate(
        (el, [x1, x2]) => {
          const point = (x: number) =>
            new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
          el.dispatchEvent(
            new TouchEvent('touchstart', {
              touches: [point(x1!)],
              changedTouches: [point(x1!)],
              bubbles: true,
            }),
          );
          el.dispatchEvent(
            new TouchEvent('touchend', {
              touches: [],
              changedTouches: [point(x2!)],
              bubbles: true,
            }),
          );
        },
        [from, to],
      );
  };
  await swipe(300, 100); // nach links → nächster
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 3' })).toBeVisible();
  await swipe(100, 320); // nach rechts → vorheriger
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 2' })).toBeVisible();
  await swipe(200, 230); // zu kurz → bleibt
  await expect(page.getByRole('dialog', { name: 'Wenige Eintrag 2' })).toBeVisible();
});
