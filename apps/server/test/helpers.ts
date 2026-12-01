import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressPolicy } from '../src/net/address-policy.js';
import { publicOnlyPolicy } from '../src/net/address-policy.js';
import { HttpClient, type Resolver } from '../src/net/http-client.js';

export function makeTempDir(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'rss-gucker-test-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Erlaubt zusätzlich 127.0.0.1 – nur für Tests gegen den lokalen Testserver. */
export const loopbackForTests: AddressPolicy = (address) =>
  address === '127.0.0.1' || publicOnlyPolicy(address);

export function testHttpClient(
  policy: AddressPolicy = loopbackForTests,
  maxBytes = 1_000_000,
  resolve?: Resolver,
) {
  return new HttpClient({
    policy,
    timeoutMs: 2000,
    maxBytes,
    userAgent: 'RSS-Gucker-Test',
    ...(resolve ? { resolve } : {}),
  });
}
