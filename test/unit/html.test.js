// Unit tests for safe-by-default HTML (src/html.js) and the check that the page uses it (scripts/html-check.mjs).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { html, raw, join, esc, isSafe } = require('../../src/html.js');

test('html`` escapes every value, so a name you typed never becomes markup', () => {
  const name = '<img src=x onerror=alert(1)> & "Tom\'s"';
  assert.equal(String(html`<b title="${name}">${name}</b>`), '<b title="&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Tom&#39;s&quot;">&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Tom&#39;s&quot;</b>');
  assert.equal(String(html`${42} ${0} ${-1.5}`), '42 0 -1.5');
  assert.equal(String(html`[${null}${undefined}]`), '[]', 'nothing for null and undefined');
  assert.equal(String(html`<b aria-pressed="${false}" hidden-x="${true}">`), '<b aria-pressed="false" hidden-x="true">', 'true and false as in a plain template');
});

test('safe markup goes in as it is: html`` inside html``, raw() for the app’s own markup, lists without .join', () => {
  const row = n => html`<li>${n}</li>`;
  assert.equal(String(html`<ul>${['a', '<b>'].map(row)}</ul>`), '<ul><li>a</li><li>&lt;b&gt;</li></ul>');
  const icon = raw('<svg viewBox="0 0 1 1"></svg>');
  assert.equal(String(html`<i>${icon}</i>`), '<i><svg viewBox="0 0 1 1"></svg></i>');
  assert.equal(raw(icon), icon, 'raw() of safe markup is the same markup');
  assert.equal(String(html`${['x', raw('<br>'), 'y&z']}`), 'x<br>y&amp;z', 'a list mixes text and markup');
  assert.equal(String(join([html`<i>1</i>`, '<2>'], raw('<br>'))), '<i>1</i><br>&lt;2&gt;');
});

test('safe markup still works where a string is expected (innerHTML, a plain template, + …)', () => {
  const b = html`<b>${'x'}</b>`;
  assert.ok(isSafe(b));
  assert.equal(`${b}`, '<b>x</b>');
  assert.equal('a' + b, 'a<b>x</b>');
  assert.equal(b.length, 8);
  assert.equal(esc('<'), '&lt;');
});

test('the page’s code: HTML only through html`` or raw(), no esc() inside html``, and the check finds each kind of mistake', async () => {
  const { checkSource, checkAll } = await import('../../scripts/html-check.mjs');
  assert.deepEqual(checkAll(), [], 'src/app follows the rules');
  const probs = src => checkSource(src, 'x.js').map(p => p.rule);
  assert.deepEqual(probs('el.innerHTML = `<b>${name}</b>`;'), ['tag']);
  assert.deepEqual(probs("el.innerHTML = '<b>' + name + '</b>';"), ['raw', 'raw']);
  assert.deepEqual(probs('el.innerHTML = html`<b>${esc(name)}</b>`;'), ['double']);
  assert.deepEqual(probs("el.innerHTML = html`<ul>${xs.map(x => html`<li>${x}</li>`).join('')}</ul>`;"), ['join']);
  assert.deepEqual(probs("el.innerHTML = html`<ul>${xs.map(x => `<li>${x}</li>`)}</ul>`;"), ['tag'], 'a nested template too');
  assert.deepEqual(probs("const I = raw('<svg></svg>'); el.innerHTML = html`<b>${name}</b>${I}`; const t = `a < b`; const s = '1 < 2';"), []);
  // a list put straight into the page shows commas between the items (found 2026-11-06 after 0.21.0)
  assert.deepEqual(probs('el.innerHTML = xs.map(x => html`<b>${x}</b>`);'), ['list']);
  assert.deepEqual(probs("el.innerHTML = on ? xs.map(x => html`<b>${x}</b>`) : '';"), ['list']);
  assert.deepEqual(probs('el.innerHTML = join(xs.map(x => html`<b>${x}</b>`));'), []);
  assert.deepEqual(probs("el.innerHTML = xs.map(x => html`<b>${x}</b>`).join('');"), []);
  assert.deepEqual(probs('el.innerHTML = html`<ul>${xs.map(x => html`<li>${x}</li>`)}</ul>`;'), []);
  assert.deepEqual(probs("// a comment with `<b>` and '<i>'\nconst x = 1;"), []);
});
