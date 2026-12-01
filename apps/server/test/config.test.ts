import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({});
    expect(config.port).toBe(3000);
    expect(config.dataDir).toBe('./data');
    expect(config.trustProxy).toEqual([]);
  });

  it('parses the trusted proxy list', () => {
    const config = loadConfig({ TRUST_PROXY: '10.0.0.5, 172.16.0.0/12,' });
    expect(config.trustProxy).toEqual(['10.0.0.5', '172.16.0.0/12']);
  });

  it('uses admin as default username for the first admin', () => {
    expect(loadConfig({ ADMIN_PASSWORD: 'geheim-geheim-1' }).admin).toEqual({
      username: 'admin',
      password: 'geheim-geheim-1',
    });
    expect(loadConfig({ ADMIN_USERNAME: 'chefin', ADMIN_PASSWORD: 'x' }).admin?.username).toBe(
      'chefin',
    );
    expect(loadConfig({ ADMIN_USERNAME: 'chefin' }).admin).toBeUndefined();
  });

  it('rejects invalid values', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/Ungültige Konfiguration/);
    expect(() => loadConfig({ LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });
});
