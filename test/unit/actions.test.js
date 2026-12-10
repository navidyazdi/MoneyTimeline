'use strict';
// Every static data-action in the markup and the parts has exactly one handler (onAction), so no button is left without one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = path.join(__dirname, '..', '..', 'src');
const dir = path.join(src, 'app');
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => path.join(dir, f));
const read = f => fs.readFileSync(f, 'utf8');
const parts = files.map(read);
const html = read(path.join(src, 'app.html'));

// actions handled by a listener of their own (not onAction)
const OTHER = {
  toggle: 'a checkbox: actions.js handles it on change, not on click',
  'add-menu': 'shell.js: opens the Add menu',
  'more-open': 'shell.js: opens the More menu',
  'theme-open': 'shell.js: opens the theme from a menu',
  'status-open': 'storage.js: the save status button (#sync) has its own listener',
  'status-settings': 'shell.js: the save status leads to Settings',
};
const DASH = /^db-/;   // dashboards.js: one listener that closes the menu first, then runs the action

test('every data-action has exactly one handler', () => {
  const found = new Set();
  const add = m => { if (m) found.add(m); };
  for (const text of [html, ...parts]) {
    for (const m of text.matchAll(/data-action="([a-z][a-z0-9-]*)"/g)) add(m[1]);
    for (const m of text.matchAll(/data-action', '([a-z][a-z0-9-]*)'/g)) add(m[1]);
    for (const m of text.matchAll(/dataset\.action = '([a-z][a-z0-9-]*)'/g)) add(m[1]);
    for (const m of text.matchAll(/menuItem\('([a-z][a-z0-9-]*)'/g)) add(m[1]);   // shell.js: menuItem(action, …)
  }
  assert.ok(found.size > 80, 'found the actions: ' + found.size);
  const handled = new Map();
  for (const text of parts) {
    for (const m of text.matchAll(/\bonAction\(\s*(\[[^\]]*\]|'[^']*')/g)) {
      for (const n of m[1].matchAll(/'([^']+)'/g)) handled.set(n[1], (handled.get(n[1]) || 0) + 1);
    }
  }
  const missing = [...found].filter(a => !handled.has(a) && !(a in OTHER) && !DASH.test(a));
  assert.deepStrictEqual(missing, [], 'no handler for: ' + missing.join(', '));
  const twice = [...handled].filter(([, n]) => n > 1).map(([a]) => a);
  assert.deepStrictEqual(twice, [], 'handled twice: ' + twice.join(', '));
  const both = [...handled.keys()].filter(a => a in OTHER || DASH.test(a));
  assert.deepStrictEqual(both, [], 'also in a listener: ' + both.join(', '));
});
