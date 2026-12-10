// Unit tests for the load-order check (scripts/loadorder.mjs): a part may not use a const, let or class of a later part
// while the page loads (found 2026-11-06: page-tours.js called isLocked() from vault-ui.js and the app didn't start).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// a tiny app: src/app.html lists the parts in order, src/app/*.js are the parts
function app(parts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-load-'));
  fs.mkdirSync(path.join(root, 'src/app'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/app.html'), Object.keys(parts).map(f => `<script src="app/${f}"></script>`).join('\n'));
  for (const [f, src] of Object.entries(parts)) fs.writeFileSync(path.join(root, 'src/app', f), src);
  return root;
}
const ROOT = path.join(__dirname, '..', '..');

test('the app: nothing runs while loading before what it needs has loaded', async () => {
  const { loadOrderProblems } = await import('../../scripts/loadorder.mjs');
  assert.deepEqual(loadOrderProblems(ROOT), []);
});

test('found: a call while loading into a later part’s const, also through other functions; fine when it waits', async () => {
  const { loadOrderProblems } = await import('../../scripts/loadorder.mjs');
  const later = '  export const isLocked = () => false;\n  export function helper() { return 1; }\n';
  // the bug of 2026-11-06, through one function
  let p = loadOrderProblems(app({ 'a.js': '  function update() { return isLocked(); }\n  update();\n', 'b.js': later }));
  assert.equal(p.length, 1);
  assert.match(p[0], /^a\.js:2: uses isLocked while the page loads \(through update\(\)\), but isLocked is declared later, in b\.js/);
  // through two functions
  p = loadOrderProblems(app({ 'a.js': '  function one() { two(); }\n  function two() { if (isLocked()) return; }\n  one();\n', 'b.js': later }));
  assert.match(p[0], /through one\(\) → two\(\)/);
  // used directly, and inside a function called right away
  assert.equal(loadOrderProblems(app({ 'a.js': '  const x = isLocked;\n', 'b.js': later })).length, 1);
  assert.equal(loadOrderProblems(app({ 'a.js': '  (() => { isLocked(); })();\n', 'b.js': later })).length, 1);
  // fine: later, in an event, after loading, a function (they are hoisted), or a part that comes before
  const ok = [
    '  document.addEventListener("click", () => isLocked());\n',
    '  queueMicrotask(() => isLocked());\n',
    '  function update() { return isLocked(); }\n  queueMicrotask(update);\n',
    '  helper();\n',
    '  const f = () => isLocked();\n',
    '  function update(isLocked) { return isLocked; }\n  update(1);\n',
  ];
  for (const src of ok) assert.deepEqual(loadOrderProblems(app({ 'a.js': src, 'b.js': later })), [], src);
  assert.deepEqual(loadOrderProblems(app({ 'b.js': later, 'a.js': '  isLocked();\n' })), [], 'declared in an earlier part');
});
