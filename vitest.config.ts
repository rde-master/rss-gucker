import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    conditions: ['@rss-gucker/source'],
  },
  ssr: {
    resolve: {
      conditions: ['@rss-gucker/source'],
    },
  },
  test: {
    include: ['{apps,packages}/*/{src,test}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', 'apps/web/e2e/**'],
  },
});
