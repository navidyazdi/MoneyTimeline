// End-to-end tests: drive the real app in a browser against a running server (BASE_URL).
// Side by side: with E2E_SERVERS set (docker compose), every worker has its own server (test/e2e/fixtures.js), so the
// tests of all files run at once, E2E_WORKERS at a time; without it they share one server and run one by one.
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './test/e2e',
  fullyParallel: !!process.env.E2E_SERVERS,
  workers: process.env.E2E_SERVERS ? +process.env.E2E_WORKERS || +process.env.E2E_SERVERS : 1,
  // side by side the machine is busy: one retry, and Playwright reports a test that needed it as flaky
  retries: process.env.E2E_SERVERS ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:8080',
    locale: 'en-US',
    timezoneId: 'Europe/Amsterdam',
    // recording a trace costs every test time; E2E_TRACE=1 records them (kept for failures). A failure always
    // leaves its error-context.md in test-results.
    trace: process.env.E2E_TRACE ? 'retain-on-failure' : 'off',
    // no animations to wait for (the app follows the system's reduce-motion setting); a test can switch it back
    reducedMotion: 'reduce',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 }, screen: { width: 1920, height: 1080 } }, grepInvert: /@phone/ },   // a big screen: no full-screen tip
    { name: 'phone', use: { ...devices['Pixel 7'] }, grep: /@phone/ },
  ],
});
