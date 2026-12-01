import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, createTestApp, type TestApp } from './app-helpers.js';
import { send, startTestServer, type TestServer } from './test-server.js';

const feedXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>MCP-Feed</title>${[1, 2, 3]
  .map(
    (i) =>
      `<item><guid>m${i}</guid><title>Meldung ${i}</title><description>Inhalt der Meldung ${i} über Raumfahrt</description></item>`,
  )
  .join('')}</channel></rss>`;

describe('mcp server', () => {
  let feeds: TestServer;
  let t: TestApp;
  let base: string;
  let token: string;
  const clients: Client[] = [];

  beforeAll(async () => {
    feeds = await startTestServer();
    feeds.route('/feed.xml', send(feedXml, 'application/rss+xml'));
  });
  afterAll(() => feeds.close());

  beforeEach(async () => {
    t = await createTestApp({ MCP_RATE_LIMIT: '1000' });
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(t.app.server.address() as AddressInfo).port}`;
    const cookie = await t.login(ADMIN.username, ADMIN.password);
    const categoryId = (
      await t.request({ method: 'GET', url: '/api/categories', cookie })
    ).json()[0].id;
    await t.request({
      method: 'POST',
      url: '/api/feeds',
      cookie,
      payload: { url: `${feeds.url}/feed.xml`, categoryId },
    });
    token = (await t.request({ method: 'POST', url: '/api/tokens/api', cookie })).json().token;
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close().catch(() => undefined)));
    await t.close();
  });

  async function connect(tok = token): Promise<Client> {
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${tok}` } },
    });
    await client.connect(transport);
    clients.push(client);
    return client;
  }

  const json = (res: Awaited<ReturnType<Client['callTool']>>) => {
    const content = res.content as { type: string; text: string }[];
    return JSON.parse(content[0]!.text);
  };

  it('can be used by an MCP client and lists the six tools', async () => {
    const client = await connect();
    expect(client.getServerVersion()?.name).toBe('rss-gucker');
    expect(client.getInstructions()).toContain('RSS Gucker');
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'get_entry',
      'list_categories',
      'list_entries',
      'list_feeds',
      'save_ai_result',
      'search_entries',
    ]);
    const save = tools.find((tool) => tool.name === 'save_ai_result')!;
    expect(save.inputSchema.required).toEqual(
      expect.arrayContaining(['entryId', 'summary', 'relevance', 'model']),
    );
    expect(tools.find((tool) => tool.name === 'list_feeds')!.annotations?.readOnlyHint).toBe(true);
  });

  it('reads entries, feeds, categories and searches', async () => {
    const client = await connect();
    const list = json(
      await client.callTool({ name: 'list_entries', arguments: { state: 'unread', limit: 2 } }),
    );
    expect(list.items).toHaveLength(2);
    expect(list.items[0].content).toBeUndefined();
    expect(list.nextCursor).not.toBeNull();

    const entry = json(
      await client.callTool({ name: 'get_entry', arguments: { id: list.items[0].id } }),
    );
    expect(entry.content.markdown).toMatch(/Inhalt der Meldung \d über Raumfahrt/);

    const found = json(
      await client.callTool({
        name: 'search_entries',
        arguments: { query: 'raumfahrt meldung 2' },
      }),
    );
    expect(found.total).toBe(1);
    expect(found.items[0].title).toBe('Meldung 2');

    expect(json(await client.callTool({ name: 'list_feeds', arguments: {} }))[0]).toMatchObject({
      title: 'MCP-Feed',
      unreadCount: 3,
    });
    expect(
      json(await client.callTool({ name: 'list_categories', arguments: {} }))[0],
    ).toMatchObject({ name: 'Allgemein', unreadCount: 3 });

    // Lesestatus bleibt unverändert.
    expect(
      json(await client.callTool({ name: 'get_entry', arguments: { id: entry.id } })).state,
    ).toBe('unread');
  });

  it('saves AI results that appear in the app', async () => {
    const client = await connect();
    const id = json(await client.callTool({ name: 'list_entries', arguments: { limit: 1 } }))
      .items[0].id;
    const saved = await client.callTool({
      name: 'save_ai_result',
      arguments: {
        entryId: id,
        summary: 'Raumfahrt kurz.',
        tags: ['raumfahrt'],
        relevance: 72,
        model: 'test-model',
      },
    });
    expect(saved.isError).toBeFalsy();
    expect(json(saved)).toMatchObject({ relevance: 72, tags: ['raumfahrt'] });
    const cookie = await t.login(ADMIN.username, ADMIN.password);
    const detail = (await t.request({ method: 'GET', url: `/api/entries/${id}`, cookie })).json();
    expect(detail.ai).toMatchObject({
      summary: 'Raumfahrt kurz.',
      relevance: 72,
      model: 'test-model',
    });

    const events = t.database.sqlite
      .prepare("SELECT type, meta FROM events WHERE type IN ('mcp.call', 'ai.saved') ORDER BY id")
      .all() as { type: string; meta: string }[];
    expect(events.map((e) => e.type)).toEqual(['mcp.call', 'mcp.call', 'ai.saved']);
  });

  it('reports errors for invalid input and foreign entries', async () => {
    const client = await connect();
    const bad = await client.callTool({
      name: 'save_ai_result',
      arguments: { entryId: 1, summary: 'x', relevance: 500, model: 'm' },
    });
    expect(bad.isError).toBe(true);
    const missing = await client.callTool({ name: 'get_entry', arguments: { id: 99999 } });
    expect(missing.isError).toBe(true);
    expect((missing.content as { text: string }[])[0]!.text).toBe('Eintrag nicht gefunden');
  });

  it('requires a valid token', async () => {
    await expect(connect('rssg_api_ungueltig')).rejects.toThrow();
    const res = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('Bearer');
    expect(
      (await fetch(`${base}/mcp`, { headers: { authorization: `Bearer ${token}` } })).status,
    ).toBe(405);
  });

  it('only sees the own data', async () => {
    await t.createUser('bert');
    const b = await t.login('bert', 'nutzer-passwort-123');
    const bToken = (await t.request({ method: 'POST', url: '/api/tokens/api', cookie: b })).json()
      .token;
    const client = await connect(bToken);
    expect(json(await client.callTool({ name: 'list_entries', arguments: {} })).items).toEqual([]);
    expect((await client.callTool({ name: 'get_entry', arguments: { id: 1 } })).isError).toBe(true);
    expect(
      (
        await client.callTool({
          name: 'save_ai_result',
          arguments: { entryId: 1, summary: 'x', relevance: 1, model: 'm' },
        })
      ).isError,
    ).toBe(true);
  });
});
