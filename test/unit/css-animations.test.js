// Unit test for the stylesheet: the toast's slide-in moves it by half its width (translateX(-50%)), because the toast
// is centred that way. A panel that isn't centred like that and borrowed it jumped sideways as it came in (the
// full-screen tip did, 0.42). Run: node --test "test/unit/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '../../src/app.css'), 'utf8');

test('css: only panels centred with translateX(-50%) use the toast’s slide-in', () => {
  const rules = css.match(/[^{}]+\{[^{}]*animation:\s*toast-in[^{}]*\}/g) || [];
  assert.ok(rules.length >= 1, 'the toast itself uses it');
  for (const r of rules) assert.match(r, /translateX\(-50%\)/, 'not centred with translateX, so toast-in moves it sideways: ' + r.trim().slice(0, 80));
});

test('css: every animation used is defined', () => {
  const defined = new Set([...css.matchAll(/@keyframes\s+([\w-]+)/g)].map(m => m[1]));
  const used = [...css.matchAll(/animation:\s*([\w-]+)/g)].map(m => m[1]).filter(n => !['none', 'inherit', 'initial', 'unset'].includes(n));
  for (const n of used) assert.ok(defined.has(n), 'no @keyframes ' + n);
});
