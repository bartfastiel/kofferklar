import { defineConfig, devices } from '@playwright/test';

// E2E against the real backend serving dist/ itself (STATIC_DIR, same CSP as Caddy), with an empty database, a
// virtual passkey and the Pixel 6 Pro format (412 px). E2E_PORT (default 4175) lets several runs share one machine.
// E2E_PORT: another port with data and output of its own, so several files can run at the same time.
const pixel6pro = { ...devices['Pixel 7'], viewport: { width: 412, height: 892 }, screen: { width: 412, height: 892 }, deviceScaleFactor: 3.5 };
const port = process.env.E2E_PORT || '4175';
const base = 'http://localhost:' + port;

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results/pw-' + port,
  timeout: 90000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'test-results/report' }]] : 'list',
  use: {
    ...pixel6pro,
    baseURL: base + '/',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    acceptDownloads: true,
  },
  webServer: {
    command: 'node tools/e2e-server.mjs',
    url: base + '/api/health',
    reuseExistingServer: false,
    env: { PORT: port, ORIGIN: base, STATIC_DIR: 'dist', DATA_DIR: 'test-results/e2e-data-' + port },
  },
});
