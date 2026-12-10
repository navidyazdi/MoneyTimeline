// Unit tests for the parts of the app as modules (scripts/modules.mjs): the import and export lines stay true.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');

test('the app: every part imports what it uses from the others, exports what they use, and writes only its own variables', async () => {
  const { problems } = await import('../../scripts/modules.mjs');
  assert.deepEqual(problems(root), [], 'run "node scripts/modules.mjs --fix" to write the lines');
});

test('the page the build makes has no import or export lines left', async () => {
  const { assemble } = await import('../../scripts/assemble.mjs');
  const out = assemble(root);
  assert.doesNotMatch(out, /^ {2}import \{/m);
  assert.doesNotMatch(out, /^ {2}export (function|const|let|var|class|async)/m);
});

test('reading the code: names in strings, comments, regular expressions and templates are not uses; ${…} in a template is', async () => {
  const { analyzeFile } = await import('../../scripts/modules.mjs');
  const src = [
    "  const a = 'b c d';   // e",
    '  /* f g */',
    '  const h = /i j/g.test(k) ? `l ${m(n)} o` : p.q + r[s];',
    '  const t = { u: v, w };',
    '  let x = 1, y = { z: 2 }, [aa, { bb: cc }] = arr;',
    '  async function dd() { return ee?.ff; }',
    '  export class GG {}',
  ].join('\n');
  const fi = analyzeFile(src);
  assert.deepEqual([...fi.top.keys()].sort(), ['GG', 'a', 'aa', 'cc', 'dd', 'h', 't', 'x', 'y'].sort());
  for (const used of ['k', 'm', 'n', 'p', 'r', 's', 'v', 'w', 'ee', 'arr']) assert.ok(fi.uses.has(used), used + ' is used');
  for (const not of ['b', 'c', 'd', 'e', 'f', 'g', 'i', 'j', 'l', 'o', 'q', 'u', 'z', 'bb', 'ff']) assert.ok(!fi.uses.has(not), not + ' is not a use');
  assert.equal(fi.top.get('GG').exported, true);
});

test('the check finds a missing import, one too many, a missing export, a write into another part and a hidden name; --fix mends the lines', async () => {
  const { problems, fix } = await import('../../scripts/modules.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-mod-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/app'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/app.css'), 'body {}\n');
    fs.writeFileSync(path.join(dir, 'src/app.html'), '<link rel="stylesheet" href="app.css">\n<script src="app/a.js"></script>\n<script src="app/b.js"></script>\n<script id="mt-source-only">x</script>\n');
    fs.writeFileSync(path.join(dir, 'src/app/a.js'), "  let count = 0;\n  function bump() { count++; }\n  const label = 'x';\n");
    fs.writeFileSync(path.join(dir, 'src/app/b.js'), "  import { label } from './a.js';\n  function show() { return bump(); }\n");
    let p = problems(dir);
    assert.ok(p.includes('b.js: uses bump from a.js without importing it'), p.join('\n'));
    assert.ok(p.includes('b.js: imports label from a.js but doesn’t use it') || p.some(x => /imports label from a\.js but doesn.t use it/.test(x)), p.join('\n'));
    assert.ok(p.some(x => /a\.js:2: bump is used by other parts but not exported/.test(x)), p.join('\n'));
    fix(dir);
    assert.deepEqual(problems(dir), [], 'fixed');
    assert.match(fs.readFileSync(path.join(dir, 'src/app/b.js'), 'utf8'), /^ {2}import \{ bump \} from '\.\/a\.js';$/m);
    assert.match(fs.readFileSync(path.join(dir, 'src/app/a.js'), 'utf8'), /^ {2}export function bump\(\)/m);
    const once = fs.readFileSync(path.join(dir, 'src/app/b.js'), 'utf8');
    fix(dir);
    assert.equal(fs.readFileSync(path.join(dir, 'src/app/b.js'), 'utf8'), once, '--fix twice changes nothing');
    // writing another part's variable, and a local name that hides an import
    fs.writeFileSync(path.join(dir, 'src/app/b.js'), "  import { bump, count } from './a.js';\n  function show() { count = 2; bump(); }\n  function other() { const bump = 1; return bump; }\n");
    p = problems(dir);
    assert.ok(p.some(x => /b\.js:2: changes count, which belongs to a\.js/.test(x)), p.join('\n'));
    assert.ok(p.some(x => /b\.js:3: declares its own bump, which hides bump from a\.js/.test(x)), p.join('\n'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the plan’s data changes only through updatePlan() in storage.js: direct changes elsewhere are found', async () => {
  const { problems } = await import('../../scripts/modules.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-plan-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/app'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/app.html'), '<script src="app/state.js"></script>\n<script src="app/storage.js"></script>\n<script src="app/b.js"></script>\n');
    fs.writeFileSync(path.join(dir, 'src/app/state.js'), "  export const state = { items: [], txns: [], people: { contacts: [] }, csv: null };\n");
    fs.writeFileSync(path.join(dir, 'src/app/storage.js'), "  import { state } from './state.js';\n  export function updatePlan(c) { Object.keys(c).forEach(k => { state[k] = c[k]; }); state.items = state.items.slice(); }\n");
    fs.writeFileSync(path.join(dir, 'src/app/b.js'), [
      "  import { state } from './state.js';",
      "  import { updatePlan } from './storage.js';",
      "  function a() { state.items = []; }",
      "  function b() { state.txns.push(1); }",
      "  function c() { state.people.contacts = []; }",
      "  function d() { state.items[0] = 1; }",
      "  function e() { state.txns.splice(0, 1); }",
      "  function f() { updatePlan({ items: state.items.concat([1]) }); state.csv = null; const n = state.items.length; return state.items.map(x => x) === n; }",
      "  function g() { if (state.items == null) return; }",
      '',
    ].join('\n'));
    const p = problems(dir).filter(x => /changes state\./.test(x));
    assert.deepEqual(p.map(x => x.split(':').slice(0, 2).join(':')), ['b.js:3', 'b.js:4', 'b.js:5', 'b.js:6', 'b.js:7'], p.join('\n'));
    assert.match(p[0], /changes state\.items directly: use updatePlan\(\{ items: … \}\) from storage\.js/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
