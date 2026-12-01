import { describe, expect, it } from 'vitest';
import { publicOnlyPolicy } from '../src/net/address-policy.js';

describe('publicOnlyPolicy', () => {
  it.each([
    '127.0.0.1',
    '127.1.2.3',
    '10.0.0.1',
    '172.16.5.4',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '255.255.255.255',
    '224.0.0.1',
    '192.0.0.1',
    '198.18.0.1',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '64:ff9b::a00:1',
    '2002:a00:1::1',
    '2001::1',
    'not-an-ip',
  ])('blocks %s', (ip) => {
    expect(publicOnlyPolicy(ip)).toBe(false);
  });

  it.each(['1.1.1.1', '93.184.215.14', '140.82.121.3', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'allows %s',
    (ip) => {
      expect(publicOnlyPolicy(ip)).toBe(true);
    },
  );
});
