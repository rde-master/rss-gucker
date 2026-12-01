import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publicOnlyPolicy } from '../src/net/address-policy.js';
import { HttpError } from '../src/net/http-client.js';
import { startTestServer, send, type TestServer } from './test-server.js';
import { testHttpClient } from './helpers.js';

describe('HttpClient', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await startTestServer();
    server.route('/ok', send('hallo'));
    server.route('/big', send('x'.repeat(5000)));
    server.route('/chunked-big', (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      for (let i = 0; i < 10; i++) res.write('y'.repeat(1000));
      res.end();
    });
    server.route('/slow', (_req, res) => {
      setTimeout(() => res.end('spät'), 5000).unref();
    });
    server.route('/redirect-ok', (_req, res) => {
      res.writeHead(302, { location: '/ok' });
      res.end();
    });
    server.route('/redirect-private', (_req, res) => {
      res.writeHead(301, { location: 'http://10.0.0.1/secret' });
      res.end();
    });
    server.route('/redirect-localhost', (_req, res) => {
      res.writeHead(301, { location: 'http://localhost/secret' });
      res.end();
    });
    server.route('/redirect-file', (_req, res) => {
      res.writeHead(301, { location: 'file:///etc/passwd' });
      res.end();
    });
    server.route('/loop', (_req, res) => {
      res.writeHead(302, { location: '/loop' });
      res.end();
    });
    server.route('/headers', (req, res) => {
      res.end(
        JSON.stringify({ ua: req.headers['user-agent'], etag: req.headers['if-none-match'] }),
      );
    });
  });

  afterAll(async () => {
    await server.close();
  });

  async function expectCode(promise: Promise<unknown>, code: HttpError['code']) {
    await expect(promise).rejects.toBeInstanceOf(HttpError);
    await expect(promise).rejects.toMatchObject({ code });
  }

  it('fetches a body', async () => {
    const res = await testHttpClient().get(`${server.url}/ok`);
    expect(res.status).toBe(200);
    expect(new TextDecoder().decode(res.body)).toBe('hallo');
  });

  it('sends user agent and custom headers', async () => {
    const res = await testHttpClient().get(`${server.url}/headers`, {
      headers: { 'if-none-match': '"abc"' },
    });
    expect(JSON.parse(new TextDecoder().decode(res.body))).toEqual({
      ua: 'RSS-Gucker-Test',
      etag: '"abc"',
    });
  });

  it('follows redirects and reports the final url', async () => {
    const res = await testHttpClient().get(`${server.url}/redirect-ok`);
    expect(res.url).toBe(`${server.url}/ok`);
  });

  it('blocks loopback with the production policy', async () => {
    await expectCode(testHttpClient(publicOnlyPolicy).get(`${server.url}/ok`), 'blocked');
  });

  it('blocks hostnames that resolve to private addresses', async () => {
    const fakeDns = async (host: string) =>
      host === 'mixed.example'
        ? [
            { address: '93.184.215.14', family: 4 },
            { address: '10.0.0.1', family: 4 },
          ]
        : [{ address: '127.0.0.1', family: 4 }];
    const client = testHttpClient(publicOnlyPolicy, 1000, fakeDns);
    await expectCode(client.get('http://intern.example/'), 'blocked');
    await expectCode(client.get('http://mixed.example/'), 'blocked');
    await expectCode(testHttpClient(publicOnlyPolicy).get('http://localhost/'), 'blocked');
    await expectCode(testHttpClient(publicOnlyPolicy).get('http://[::1]/'), 'blocked');
    await expectCode(
      testHttpClient(publicOnlyPolicy).get('http://169.254.169.254/latest/meta-data'),
      'blocked',
    );
  });

  it('blocks redirects into private networks', async () => {
    await expectCode(testHttpClient().get(`${server.url}/redirect-private`), 'blocked');
    await expectCode(testHttpClient().get(`${server.url}/redirect-localhost`), 'blocked');
  });

  it('rejects non-http schemes, also after redirects', async () => {
    await expectCode(testHttpClient().get('file:///etc/passwd'), 'invalid_url');
    await expectCode(testHttpClient().get('ftp://example.com/'), 'invalid_url');
    await expectCode(testHttpClient().get(`${server.url}/redirect-file`), 'invalid_url');
  });

  it('rejects urls with credentials', async () => {
    await expectCode(testHttpClient().get('http://user:pw@example.com/'), 'invalid_url');
  });

  it('enforces the size limit by content-length and while streaming', async () => {
    await expectCode(testHttpClient(undefined, 1000).get(`${server.url}/big`), 'too_large');
    await expectCode(testHttpClient(undefined, 1000).get(`${server.url}/chunked-big`), 'too_large');
  });

  it('enforces the timeout', async () => {
    await expectCode(testHttpClient().get(`${server.url}/slow`, { timeoutMs: 300 }), 'timeout');
  });

  it('stops redirect loops', async () => {
    await expectCode(testHttpClient().get(`${server.url}/loop`), 'too_many_redirects');
  });
});

describe('HttpClient.post', () => {
  it('posts form data and enforces the address policy', async () => {
    const server = await startTestServer();
    server.route('/echo', (req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => res.end(JSON.stringify({ type: req.headers['content-type'], body })));
    });
    try {
      const res = await testHttpClient().post(
        `${server.url}/echo`,
        new URLSearchParams({ a: '1', b: 'ä' }),
      );
      expect(JSON.parse(new TextDecoder().decode(res.body))).toEqual({
        type: 'application/x-www-form-urlencoded',
        body: 'a=1&b=%C3%A4',
      });
      await expect(
        testHttpClient(publicOnlyPolicy).post(`${server.url}/echo`, { x: 1 }),
      ).rejects.toMatchObject({ code: 'blocked' });
    } finally {
      await server.close();
    }
  });
});
