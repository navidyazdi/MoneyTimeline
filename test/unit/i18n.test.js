// Unit tests for the translations (src/i18n.js, src/lang-nl.js, the demo library). Run: node --test "test/unit/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const I = require('../../src/i18n.js');
const nl = require('../../src/lang-nl.js');

const holes = s => (s.match(/\{\d?\}/g) || []).length;

test('i18n: exact texts, values filled in, other orders, and the spaces around a text', () => {
  I.add('xx', { 'Save': 'Opslaan', 'Saved in {}': 'Opgeslagen in {}', '{} owes {}': '{2} krijgt van {1}', 'Rent': 'Huur', 'Added “{}”': '„{}” toegevoegd' });
  I.use('xx');
  assert.equal(I.t('Save'), 'Opslaan');
  assert.equal(I.t('  Save \n'), '  Opslaan \n');
  assert.equal(I.t('Saved in the file'), 'Opgeslagen in the file');
  assert.equal(I.t('Sam owes Lena'), 'Lena krijgt van Sam');
  assert.equal(I.t('Added “Rent”'), '„Huur” toegevoegd', 'a value that is itself in the dictionary is translated too');
  assert.equal(I.t('Something new'), 'Something new', 'unknown text stays');
  assert.ok(I.missing().includes('Something new'));
  assert.equal(I.t('€1,200'), '€1,200');
  I.use('en');
  assert.equal(I.t('Save'), 'Save', 'English is the page itself');
});

test('i18n: texts put together from parts are translated part by part; English ordinals become Dutch', () => {
  I.add('nl', nl);
  I.use('nl');
  assert.equal(I.t('Regular cost · €600 · 3 nov'), 'Vaste last · €600 · 3 nov');
  assert.equal(I.t('Current account, november 2026'), 'Betaalrekening, november 2026');
  assert.equal(I.t('The 24th'), 'De 24e');
  assert.equal(I.t('€35 less than the plan expected'), '€35 minder dan het plan verwachtte');
  assert.equal(I.t('€115,526 more than at the start (€31,400)'), '€115,526 meer dan aan het begin (€31,400)');
  assert.equal(I.t('Edit regular cost'), 'Vaste last bewerken');
  assert.equal(I.t('Fold Month details'), 'Maanddetails inklappen');
  I.use('en');
});

test('i18n: a key with a straight apostrophe matches the page’s curly one, and the other way round', () => {
  // the welcome screen says “what’s in your current account…”; the dictionaries had “what's” and it stayed English
  I.add('nl', nl);
  I.use('nl');
  assert.equal(I.t('what’s in your current account and savings today.'), nl["what's in your current account and savings today."]);
  assert.equal(I.t("what's in your current account and savings today."), nl["what's in your current account and savings today."]);
  I.add('xx', { 'Sam’s plan': 'Het plan van Sam', 'Only what’s left from day {}': 'Alleen wat over is vanaf dag {}' });
  I.use('xx');
  assert.equal(I.t("Sam's plan"), 'Het plan van Sam');
  assert.equal(I.t("Only what's left from day 4"), 'Alleen wat over is vanaf dag 4');
  I.use('en');
});

test('lang-nl: every translation keeps the values of its English text', () => {
  const bad = Object.entries(nl).filter(([k, v]) => (k.match(/\{\}/g) || []).length !== holes(v));
  assert.deepEqual(bad, []);
  assert.ok(Object.keys(nl).length > 1900);
});

test('lang-fa: Persian has every Dutch text, keeps the values of each, and none is left empty', () => {
  const fa = require('../../src/lang-fa.js');
  assert.deepEqual(Object.keys(nl).filter(k => !(k in fa)), [], 'every text with Dutch has Persian too');
  const nums = s => (s.match(/\{\d\}/g) || []).sort().join();
  const bad = Object.entries(fa).filter(([k, v]) => !v || holes(k) !== holes(v) || (nums(k) && nums(k) !== nums(v)));
  assert.deepEqual(bad, []);
  I.add('fa', fa); I.use('fa');
  assert.equal(I.t('Cash flow'), 'جریان نقدی');
  I.use('en');
});

test('demo library: every question, answer and item has a Dutch translation', () => {
  const lib = JSON.parse(fs.readFileSync(path.join(__dirname, '../../demos/library.json'), 'utf8'));
  const tr = (lib.translations || {}).nl || {};
  const texts = new Set();
  lib.questions.forEach(q => { texts.add(q.title); texts.add(q.title.replace(/\?$/, '') + ': {}'); q.options.forEach(o => { texts.add(o.label); if (o.hint) texts.add(o.hint); }); });
  const walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (typeof o.name === 'string') texts.add(o.name); Object.values(o).forEach(walk); } };
  walk(lib.blocks);
  assert.deepEqual([...texts].filter(t => !(t in tr)), []);
});

test('dictionaries: no text is listed twice (a later entry would silently replace the first; found 2026-12-17, "Saved in")', () => {
  const fs = require('fs'), path = require('path');
  for (const f of ['lang-nl.js', 'lang-fa.js']) {
    const src = fs.readFileSync(path.join(__dirname, '../../src', f), 'utf8');
    const keys = [...src.matchAll(/^ {2}("(?:[^"\\]|\\.)*"):/gm)].map(m => JSON.parse(m[1]));
    const seen = new Set(), twice = keys.filter(k => seen.has(k) || !seen.add(k));
    assert.deepEqual(twice, [], f);
  }
});

// found 2026-12-17: the phone steps of the Month by month tour (0.27) stayed English in Dutch and Persian; every
// title and text of every tour and guide needs both
test('i18n: every tour step has a Dutch and a Persian translation', () => {
  const fa = require('../../src/lang-fa.js');
  const src = fs.readFileSync(path.join(__dirname, '../../src/app/tour.js'), 'utf8');
  const block = src.slice(src.indexOf('export const TOURS'), src.indexOf('export const TOUR_GUIDES'));
  const texts = [];
  const re = /(?:title|text): '((?:[^'\\]|\\.)*)'/g;
  for (let m = re.exec(block); m; m = re.exec(block)) texts.push(m[1].replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(.)/g, '$1'));
  assert.ok(texts.length > 100, 'the tours were read');
  assert.ok(texts.includes('Tour: Bills') && texts.includes('Tour: Purchases') && texts.includes('Tour: Month in review'));
  assert.deepEqual(texts.filter(t => !(t in nl)), [], 'Dutch');
  assert.deepEqual(texts.filter(t => !(t in fa)), [], 'Persian');
});

// found 2026-12-17: on a phone, Starting point folded said "Current €2,300 · Buffer €500" in Dutch and Persian
test('i18n: the folded Starting point summary is translated part by part', () => {
  const fa = require('../../src/lang-fa.js');
  const line = '1 Oct 2026 · Current account €2,300 · Savings €4,600 · 4 accounts · Safety buffer €500';
  I.add('nl', nl); I.use('nl');
  assert.equal(I.t(line), '1 Oct 2026 · Betaalrekening €2,300 · Spaarrekening €4,600 · 4 rekeningen · Veiligheidsbuffer €500');
  I.add('fa', fa); I.use('fa');
  assert.ok(!/[A-Za-z]{3,}/.test(I.t(line).replace('Oct', '')), I.t(line));
  I.use('en');
});

// found 2026-12-17: the check-in said "Plan verwachtte €4,000 · Matches the plan": "Plan expected {}" took the rest of
// the line as its value, so the part after the dot was never looked up
test('i18n: a value never runs over the dot between two parts', () => {
  I.add('nl', nl); I.use('nl');
  assert.equal(I.t('Plan expected €4,000 · Matches the plan'), 'Plan verwachtte €4,000 · Klopt met het plan');
  assert.equal(I.t('Plan expected €4,000'), 'Plan verwachtte €4,000');
  I.use('en');
});
