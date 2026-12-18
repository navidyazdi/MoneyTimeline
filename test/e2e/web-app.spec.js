// The phone web app (0.42): open the address in a phone's browser and put it on the Home Screen, like an app. On an
// iPhone the banner shows Safari's two taps; where the browser offers to install (Android's Chrome) it is one button.
// Google Drive backup on the web: the page goes to Google and comes back with an hour's access; when it ran out and a
// backup is due, Overview asks for a tap. Without Google, Overview reminds you to save a backup (iCloud via Files).
// Google's sign-in page and Drive's API are faked here: no request leaves the test.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');
const { payload, ITEMS, EMAIL, fakeDrive, putPhonePlan } = require('./fake-drive');

const PHONE_HOST = fs.readFileSync(path.join(__dirname, '../../src/hosts/phone-host.js'), 'utf8');
const CLIENT_ID = 'test-web.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const GD_KEY = 'money-timeline-gdrive';
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

// the page as dist/pwa serves it: phone-host.js, with the web client's id as the build fills it in (or none)
// o: { google: false, iphone, standalone, conf, prefs, since (days ago this phone first had a plan) }
async function useWebApp(page, o) {
  o = o || {};
  const host = o.google === false ? PHONE_HOST : PHONE_HOST.replace('__GOOGLE_WEB_CLIENT_ID__', CLIENT_ID);
  await page.route(url => url.pathname === '/', async route => {
    const r = await route.fetch();
    const body = (await r.text()).replace(/<script id="mt-host">[\s\S]*?<\/script>/, () => '<script id="mt-host">\n' + host + '\n</script>');
    await route.fulfill({ response: r, body });
  });
  await page.addInitScript(([o, GD_KEY, UA]) => {
    if (o.iphone) {
      Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => UA });
      Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'iPhone' });
    }
    if (o.standalone) Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true });
    if (sessionStorage.getItem('web-setup')) return;   // once: not again when the page comes back from Google
    sessionStorage.setItem('web-setup', '1');
    localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5));
    localStorage.setItem('money-timeline-prefs', JSON.stringify(Object.assign({ tourOffered: true, updateCheck: false }, o.prefs || {})));
    if (o.conf) localStorage.setItem(GD_KEY, JSON.stringify(o.conf));
    if (o.since) localStorage.setItem('money-timeline-phone-since', new Date(Date.now() - o.since * 864e5).toISOString());
  }, [o, GD_KEY, IPHONE_UA]);
}
// Google's sign-in page: it sends the page straight back, with a token for Drive's app folder (or "access denied")
async function fakeGoogle(page, o) {
  o = o || {};
  const g = { asks: [] };
  await page.route('https://accounts.google.com/**', route => {
    const u = new URL(route.request().url()), p = u.searchParams;
    g.asks.push(u);
    const back = o.deny ? { error: 'access_denied', state: p.get('state') }
      : { access_token: 'token-' + g.asks.length, token_type: 'Bearer', expires_in: '3599', scope: o.scope || p.get('scope'), state: p.get('state') };
    return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><script>location.replace(${JSON.stringify(p.get('redirect_uri') + '#' + new URLSearchParams(back))})</script>` });
  });
  return g;
}
async function openWithPlan(page, items) {
  await page.goto('/');
  await expect(page.locator('#sync')).toHaveAttribute('data-state', /idle|ok/);
  await putPhonePlan(page, payload(items || ITEMS));
  await page.reload();
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'ok');
}

test('iPhone: the banner shows Safari’s two taps before you start; Not now hides it, Settings keeps the steps @phone', async ({ page }) => {
  await useWebApp(page, { iphone: true, google: false });
  await page.goto('/');
  await expect(page.locator('#welcomeCard')).toBeVisible();
  const bar = page.locator('#installBar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('Put Money Timeline on your Home Screen');
  await expect(bar.locator('.ib-steps li')).toHaveText(['Tap Share in Safari’s toolbar', 'Choose Add to Home Screen']);
  await expect(bar).toContainText('Do this before you start');
  await expect(bar.getByRole('button', { name: 'Install' })).toHaveCount(0);   // Safari has no install prompt
  // it doesn't cover the page's own buttons: they stay clickable above it
  const barBox = await bar.boundingBox(), vp = page.viewportSize();
  expect(barBox.y + barBox.height).toBeLessThanOrEqual(vp.height);
  await bar.getByRole('button', { name: 'Not now' }).click();
  await expect(bar).toBeHidden();
  await page.reload();
  await expect(page.locator('#welcomeCard')).toBeVisible();
  await expect(bar).toBeHidden();
  await page.goto('/#settings');
  await expect(page.locator('#installCard')).toBeVisible();
  await expect(page.locator('#installIos')).toBeVisible();
  await expect(page.locator('#installIos')).toContainText('tap Share in Safari’s toolbar, then Add to Home Screen');
  await expect(page.locator('#installBtn')).toBeHidden();
});

test('iPhone: opened from the Home Screen, nothing to install @phone', async ({ page }) => {
  await useWebApp(page, { iphone: true, standalone: true, google: false });
  await page.goto('/');
  await expect(page.locator('#welcomeCard')).toBeVisible();
  await expect(page.locator('#installBar')).toBeHidden();
  await page.goto('/#settings');
  await expect(page.locator('#installCard')).toBeHidden();
});

test('iPhone: the banner in Persian @phone', async ({ page }) => {
  await useWebApp(page, { iphone: true, google: false, prefs: { language: 'fa' } });
  await page.goto('/');
  const bar = page.locator('#installBar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('Money Timeline را به صفحهٔ اصلی اضافه کنید');
  await expect(bar.locator('.ib-steps li').first()).toContainText('Share');
  await expect(bar.getByRole('button', { name: 'الان نه' })).toBeVisible();
});

test('Android’s Chrome offers to install: the banner’s Install button asks it @phone', async ({ page }) => {
  await useWebApp(page, { google: false });
  await page.goto('/');
  await expect(page.locator('#welcomeCard')).toBeVisible();
  const bar = page.locator('#installBar');
  await expect(bar).toBeHidden();   // nothing offered yet
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__asked = (window.__asked || 0) + 1; return Promise.resolve(); };
    window.dispatchEvent(e);
  });
  await expect(bar).toContainText('Install Money Timeline');
  await bar.getByRole('button', { name: 'Install' }).click();
  expect(await page.evaluate(() => window.__asked)).toBe(1);
  await expect(bar).toBeHidden();   // the browser asks once per offer
});

test('the Android app has no banner: it is installed already @phone', async ({ page }) => {
  await useWebApp(page, { google: false });
  await page.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => false, Plugins: {} }; });
  await page.goto('/');
  await expect(page.locator('#welcomeCard')).toBeVisible();
  await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => Promise.resolve(); window.dispatchEvent(e); });
  await expect(page.locator('#installBar')).toBeHidden();
});

test('web: Sign in with Google goes to Google and back to Settings, and the first backup goes to Drive @phone', async ({ page }) => {
  await useWebApp(page);
  const drive = await fakeDrive(page);
  const google = await fakeGoogle(page);
  await openWithPlan(page);
  await page.goto('/#settings');
  const card = page.locator('#driveCard');
  await expect(card).toBeVisible();
  await expect(card).toContainText('The Android app uses the same backup');
  await card.getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.locator('#toast')).toContainText('Backed up to Google Drive.');
  // what Google was asked: this app, Drive's app folder only, a token back to the app's own address
  expect(google.asks).toHaveLength(1);
  const q = google.asks[0].searchParams;
  expect(q.get('client_id')).toBe(CLIENT_ID);
  expect(q.get('scope')).toBe(SCOPE);
  expect(q.get('response_type')).toBe('token');
  expect(q.get('redirect_uri')).toBe(new URL('/', page.url()).href);
  expect(q.get('prompt')).toBe('select_account');
  expect(q.get('state')).toMatch(/^[0-9a-f]{32}$/);
  // back where you were, with the token out of the address
  expect(new URL(page.url()).hash).toBe('#settings');
  await expect(page.locator('#gdAccount')).toHaveText(EMAIL);
  expect(drive.uploads).toContain('money-timeline-plan.json');
  expect(JSON.parse(drive.files['money-timeline-plan.json'].text).items.map(i => i.name)).toEqual(['Salary', 'Rent']);
  // the token is kept for this session only, never on disk
  const stored = await page.evaluate(() => JSON.stringify(localStorage));
  expect(stored).not.toContain('token-1');
});

test('web: a backup is due after Google’s hour ran out, Overview asks for a tap and it backs up @phone', async ({ page }) => {
  const twoDaysAgo = new Date(Date.now() - 2 * 864e5).toISOString();
  await useWebApp(page, { conf: { email: EMAIL, name: 'Sam Example', freq: 'daily', lastAt: twoDaysAgo, wrote: {} } });
  const drive = await fakeDrive(page, { 'money-timeline-plan.json': { id: 'L', text: JSON.stringify(payload(ITEMS)), modifiedTime: twoDaysAgo } });
  const google = await fakeGoogle(page);
  await openWithPlan(page, [...ITEMS, { id: 'g', kind: 'expense', name: 'Gym', amount: 30 }]);
  const card = page.locator('#bkRemindCard');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('Time for a backup');
  expect(google.asks).toHaveLength(0);   // nothing happens behind your back: Google's page opens only on a tap
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.locator('#toast')).toContainText('Backed up to Google Drive.');
  expect(google.asks).toHaveLength(1);
  expect(google.asks[0].searchParams.get('login_hint')).toBe(EMAIL);   // the same account, no account picker
  expect(JSON.parse(drive.files['money-timeline-plan.json'].text).items.map(i => i.name)).toContain('Gym');
  await expect(card).toBeHidden();
  expect(page.url()).not.toContain('access_token');
});

test('web: a fresh phone restores from Google Drive on the welcome screen @phone', async ({ page }) => {
  await useWebApp(page);
  const now = new Date().toISOString();
  await fakeDrive(page, { 'money-timeline-plan.json': { id: 'L', text: JSON.stringify(payload(ITEMS)), modifiedTime: now } });
  await fakeGoogle(page);
  await page.goto('/');
  const btn = page.locator('#welcomeCard').getByRole('button', { name: 'Restore from Google Drive' });
  await expect(btn).toBeVisible();
  await btn.click();
  const dlg = page.locator('#askDlg');
  await expect(dlg).toContainText('Restore from Google Drive');
  await expect(dlg.locator('#gdCopy option').first()).toContainText('The latest copy');
  await dlg.getByRole('button', { name: 'Restore' }).click();
  await expect(dlg).toContainText('Restore 2 items from Google Drive?');
  await dlg.getByRole('button', { name: 'Replace my plan' }).click();
  await expect(page.locator('#toast')).toContainText('Plan restored.');
  await expect(page.locator('#welcomeCard')).toBeHidden();
});

test('web: cancelled at Google, or an answer this page didn’t ask for: nothing signs in @phone', async ({ page }) => {
  await useWebApp(page);
  await fakeDrive(page);
  await fakeGoogle(page, { deny: true });
  await openWithPlan(page);
  await page.goto('/#settings');
  await page.locator('#driveCard').getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.locator('#toast')).toContainText('Sign-in was cancelled.');
  expect(new URL(page.url()).hash).toBe('#settings');
  await expect(page.locator('#driveCard').getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  // a token in the address that no sign-in of this page asked for (another site sent you here) is thrown away
  await page.goto('about:blank');
  await page.goto('/#access_token=token-7&token_type=Bearer&expires_in=3599&scope=' + encodeURIComponent(SCOPE) + '&state=not-ours');
  await expect(page.locator('#toast')).toContainText('Google sign-in didn’t work. Try again.');
  expect(page.url()).not.toContain('token-7');
  await page.goto('/#settings');
  await expect(page.locator('#driveCard').getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('money-timeline-google'))).not.toContain('token-7');
});

test('without Google: after a week Overview asks you to save a backup; saving it puts the reminder away @phone', async ({ page }) => {
  await useWebApp(page, { google: false, iphone: true, standalone: true, since: 8 });
  await openWithPlan(page);
  const card = page.locator('#bkRemindCard');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('Keep a copy of your plan');
  await expect(card).toContainText('choose Save to Files and iCloud Drive');
  await expect(card).not.toContainText('Google');
  const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Save a backup' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^money-timeline-backup.*\.json$/);
  await expect(card).toBeHidden();
  await page.reload();
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'ok');
  await expect(card).toBeHidden();
});

test('the reminder waits a week, Later puts it off, and it speaks Persian @phone', async ({ page }) => {
  await useWebApp(page, { google: false, since: 3 });
  await openWithPlan(page);
  await expect(page.locator('#view-overview')).toBeVisible();
  await expect(page.locator('#bkRemindCard')).toBeHidden();   // 3 days: not yet
  await page.evaluate(() => localStorage.setItem('money-timeline-phone-since', new Date(Date.now() - 9 * 864e5).toISOString()));
  await page.reload();
  const card = page.locator('#bkRemindCard');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Save a backup to your files or your cloud.');
  await card.getByRole('button', { name: 'Later' }).click();
  await expect(card).toBeHidden();
  await page.evaluate(() => { localStorage.removeItem('money-timeline-backup-later'); const p = JSON.parse(localStorage.getItem('money-timeline-prefs')); p.language = 'fa'; localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); });
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('یک نسخه از برنامه‌تان نگه دارید');
  await expect(card.getByRole('button', { name: 'ذخیرهٔ پشتیبان' })).toBeVisible();
});
