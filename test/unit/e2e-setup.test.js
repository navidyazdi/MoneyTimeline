// The e2e tests run side by side, each worker with its own server (test/e2e/fixtures.js). A spec that takes test from
// @playwright/test directly, or picks the server itself (process.env.BASE_URL), would put its plan on one server and
// open the page on another (found 2026-11-08: two tests did, and failed only when run side by side).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
// inside the Docker image (Dockerfile) only the app's files are copied: tests about the repository itself skip there
const whole = { skip: !fs.existsSync(path.join(root, '.git')) && 'needs the whole repository' };

test('every e2e spec takes test from ./fixtures and uses the baseURL fixture, not process.env.BASE_URL', whole, () => {
  const dir = path.join(__dirname, '..', 'e2e');
  const specs = fs.readdirSync(dir).filter(f => f.endsWith('.spec.js'));
  assert.ok(specs.length > 20);
  const bad = [];
  for (const f of specs) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    if (/require\(['"]@playwright\/test['"]\)/.test(s)) bad.push(`${f}: takes test from @playwright/test`);
    if (/process\.env\.BASE_URL/.test(s)) bad.push(`${f}: uses process.env.BASE_URL`);
  }
  assert.deepEqual(bad, []);
});
