import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './test/ui',
  timeout: 40_000,
  fullyParallel: false,
  webServer: process.env.TSUKO_TEST_URL
    ? undefined
    : {
        command: 'npx vite preview --host 127.0.0.1 --port 8888',
        url: 'http://127.0.0.1:8888',
        reuseExistingServer: true,
      },
  use: {
    baseURL: process.env.TSUKO_TEST_URL ?? 'http://127.0.0.1:8888',
    headless: true,
    screenshot: 'only-on-failure',
    // CI keeps a trace of each failed test with its screenshots (uploaded with test-results/).
    trace: process.env.CI ? 'retain-on-failure' : 'off',
  },
  reporter: 'list',
});
