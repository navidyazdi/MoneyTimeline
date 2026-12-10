// 0.18: the Docker app can be installed as an app (manifest + service worker); the install button needs a real browser prompt, so only the wiring is checked.
const { test, expect } = require('./fixtures');

test('Docker app: page has the manifest link and a service worker registers', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); });
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())), { timeout: 8000 }).toBe(true);
  // no install prompt was offered in the test browser: the card stays hidden
  await expect(page.locator('#installCard')).toBeHidden();
});
