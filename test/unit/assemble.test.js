// Unit tests for how the page is put together from its source files (scripts/assemble.mjs).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');

test('every file in src/app is in the page once, in the order src/app.html lists them', async () => {
  const { appParts } = await import('../../scripts/assemble.mjs');
  const parts = appParts(root);
  assert.equal(parts[0], 'core.js', 'core.js comes first: it checks the shared scripts and takes what it needs from them');
  assert.deepEqual([...parts].sort(), fs.readdirSync(path.join(root, 'src/app')).filter(f => f.endsWith('.js')).sort());
});

test('the built page has the styles and one script with every part inside one function, and nothing it would load', async () => {
  const { assemble, appParts, stripModuleLines } = await import('../../scripts/assemble.mjs');
  const out = assemble(root);
  assert.doesNotMatch(out, /<script src=|href="app\.css"|mt-source-only|src\/app\/\*\.js, in this order/);
  assert.equal(out.split('<style>').length, 3, 'the app’s styles and the built-in font');
  assert.equal(out.split('\n(function () {\n').length, 2, 'one function around all the parts');
  for (const f of appParts(root)) {   // each part, without its import and export lines, in that function
    const code = stripModuleLines(fs.readFileSync(path.join(root, 'src/app', f), 'utf8').replace(/\r\n/g, '\n'));
    assert.ok(out.includes(code), f);
  }
  assert.doesNotMatch(out, /\r\n/, 'the same page from a Windows checkout as from Linux');
});

test('a part that src/app.html doesn’t list, or lists twice, stops the build with a clear message', async () => {
  const { assemble } = await import('../../scripts/assemble.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-assemble-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/app'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/app.css'), 'body {}\n');
    fs.writeFileSync(path.join(dir, 'src/app/a.js'), '  const A = 1;\n');
    fs.writeFileSync(path.join(dir, 'src/app/b.js'), '  const B = A;\n');
    const page = tags => `<link rel="stylesheet" href="app.css">\n${tags}<script id="mt-source-only">x</script>\n`;
    fs.writeFileSync(path.join(dir, 'src/app.html'), page('<script src="app/a.js"></script>\n'));
    assert.throws(() => assemble(dir), /src\/app\/b\.js is not in src\/app\.html/);
    fs.writeFileSync(path.join(dir, 'src/app.html'), page('<script src="app/a.js"></script>\n<script src="app/a.js"></script>\n<script src="app/b.js"></script>\n'));
    assert.throws(() => assemble(dir), /lists a\.js more than once/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a name declared in two parts of src/app stops the build (they share one function)', async () => {
  // bug found 2026-11-05: dashboards.js and prefs.js both had saveDash(); the later one silently replaced the other
  const { assemble, clashes, appParts } = await import('../../scripts/assemble.mjs');
  assert.deepEqual(clashes(root, appParts(root)), [], 'the real parts have no clashes');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-clash-'));
  try {
    fs.mkdirSync(path.join(dir, 'src/app'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'src/app.css'), 'body {}\n');
    fs.writeFileSync(path.join(dir, 'src/app/a.js'), '  function save() {}\n  const { x, y: z } = o;\n');
    fs.writeFileSync(path.join(dir, 'src/app/b.js'), '  function save() {}\n  let z = 1;\n  function inner() { function save() {} }\n');
    fs.writeFileSync(path.join(dir, 'src/app.html'), '<link rel="stylesheet" href="app.css">\n<script src="app/a.js"></script>\n<script src="app/b.js"></script>\n<script id="mt-source-only">x</script>\n');
    assert.deepEqual(clashes(dir, ['a.js', 'b.js']), [['save', ['a.js', 'b.js']], ['z', ['a.js', 'b.js']]]);
    assert.throws(() => assemble(dir), /declared in more than one part of src\/app.*save \(a\.js, b\.js\)/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// found 2026-11-08: a scripted edit left a lone carriage return in info.js. A Windows checkout hid it (the build
// turns line ends into \n), and only the release on Linux failed. This catches it on any computer.
test('no source file has a carriage return that is not part of a line end', () => {
  const bad = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|mjs|html|css|json|md)$/.test(e.name) && /\r(?!\n)|\r\r\n/.test(fs.readFileSync(p, 'utf8'))) bad.push(path.relative(root, p));
  });
  ['src', 'scripts', 'server', 'test'].forEach(d => walk(path.join(root, d)));
  assert.deepEqual(bad, []);
});
