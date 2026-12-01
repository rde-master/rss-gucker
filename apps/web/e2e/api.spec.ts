import { expect, test } from '@playwright/test';
import { addFeedViaApi, loginAsFreshUser } from './helpers';

test('Token erzeugen, API und MCP nutzen, KI-Ergebnis erscheint in Übersicht und Popup', async ({
  page,
  playwright,
  baseURL,
}) => {
  await loginAsFreshUser(page);
  await addFeedViaApi(page, '/wenige.xml');

  await page.goto('/verwaltung/api');
  await expect(page.getByText('Noch kein Token vorhanden.')).toBeVisible();
  await page.getByRole('button', { name: 'Token erzeugen' }).click();
  const tokenText = page.getByTestId('neues-token');
  await expect(tokenText).toHaveText(/^rssg_api_/);
  const token = (await tokenText.textContent())!;
  // Beispiele enthalten das frische Token.
  await expect(page.getByText(`Bearer ${token}`).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Endpunkte' })).toBeVisible();
  await expect(page.getByText('/api/v1/entries/{id}/ai')).toBeVisible();

  // Eigener Client ohne Sitzungscookie – nur mit dem Token.
  const client = await playwright.request.newContext({
    baseURL: baseURL!,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
  const list = await (await client.get('/api/v1/entries?state=unread&limit=1')).json();
  const entry = list.items[0];
  expect(entry.title).toBe('Wenige Eintrag 1');
  expect(entry.content.markdown).toContain('Text zu Wenige 1.');

  const saved = await client.put(`/api/v1/entries/${entry.id}/ai`, {
    data: {
      summary: 'Ein kurzer Testeintrag.',
      tags: ['test', 'kurz'],
      relevance: 91,
      model: 'e2e-modell',
    },
  });
  expect(saved.status()).toBe(200);
  expect((await client.post('/api/v1/feeds', { data: {} })).status()).toBe(405);

  // MCP-Endpunkt mit demselben Token
  const mcp = await client.post('/mcp', {
    headers: { Accept: 'application/json, text/event-stream' },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'e2e', version: '1' },
      },
    },
  });
  expect(mcp.status()).toBe(200);
  expect((await mcp.json()).result.serverInfo.name).toBe('rss-gucker');
  await client.dispose();

  // Token wird nach dem Neuladen nicht mehr angezeigt.
  await page.reload();
  await expect(page.getByTestId('neues-token')).toHaveCount(0);
  await expect(page.getByText(/zuletzt benutzt/)).toBeVisible();

  await page.goto('/');
  const card = page.locator('article[data-entry-id]').filter({ hasText: 'Wenige Eintrag 1' });
  await expect(card.getByLabel('KI-Relevanz 91 von 100')).toBeVisible();
  await card.click();
  const ai = page
    .getByRole('dialog', { name: 'Wenige Eintrag 1' })
    .getByRole('region', { name: 'KI-Ergebnis' });
  await expect(ai).toContainText('Ein kurzer Testeintrag.');
  await expect(ai).toContainText('e2e-modell');
  await expect(ai.getByRole('list', { name: 'Schlagwörter' }).getByRole('listitem')).toHaveText([
    'test',
    'kurz',
  ]);
});

test('Neues Token macht das alte ungültig', async ({ page, playwright, baseURL }) => {
  await loginAsFreshUser(page);
  await page.goto('/verwaltung/api');
  await page.getByRole('button', { name: 'Token erzeugen' }).click();
  const first = (await page.getByTestId('neues-token').textContent())!;
  await page.getByRole('button', { name: 'Neues Token erzeugen' }).click();
  await page
    .getByRole('dialog', { name: 'Neues Token erzeugen?' })
    .getByRole('button', { name: 'Neues Token erzeugen' })
    .click();
  await expect(page.getByTestId('neues-token')).not.toHaveText(first);
  const second = (await page.getByTestId('neues-token').textContent())!;

  const call = async (tok: string) => {
    const ctx = await playwright.request.newContext({
      baseURL: baseURL!,
      extraHTTPHeaders: { Authorization: `Bearer ${tok}` },
    });
    const status = (await ctx.get('/api/v1/feeds')).status();
    await ctx.dispose();
    return status;
  };
  expect(await call(first)).toBe(401);
  expect(await call(second)).toBe(200);
});
