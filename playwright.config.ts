import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: 'apps/web/e2e',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobil', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // Testserver mit Beispiel-Feeds auf 127.0.0.1 (siehe apps/server/test/e2e-server.ts).
    command:
      'pnpm --filter @rss-gucker/server exec tsx --conditions=@rss-gucker/source test/e2e-server.ts',
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    env: {
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: '../../test-results/e2e-data',
      WEB_DIST_DIR: '../web/dist',
      LOG_LEVEL: 'warn',
      APP_VERSION: 'e2e',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: 'e2e-admin-passwort',
      E2E_FEED_PORT: String(port + 1),
      // Alle Tests melden sich von 127.0.0.1 an.
      LOGIN_IP_LIMIT: '1000',
      // Beispiel-Feeds verlinken teils auf externe Seiten; kurz halten.
      FETCH_TIMEOUT_SECONDS: '3',
    },
  },
});
