// The e2e tests run side by side: each worker talks to its own server (server/test-servers.mjs: port 8100 + its
// number), so one test's plan never shows up in another. Every spec takes test and expect from here.
const base = require('@playwright/test');

const perWorker = !!process.env.E2E_SERVERS;
exports.test = base.test.extend({
  baseURL: async ({ baseURL }, use, testInfo) => {
    await use(perWorker ? `http://localhost:${8100 + testInfo.parallelIndex}` : baseURL);
  },
});
exports.expect = base.expect;
