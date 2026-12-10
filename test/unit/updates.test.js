// Unit tests for the new-version check (engine.js: versionNewer, releaseFrom).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

test('versions: newer by number, not by text', () => {
  assert.equal(E.versionNewer('0.16.1', '0.16.0'), true);
  assert.equal(E.versionNewer('v0.16.0', '0.15.9'), true);
  assert.equal(E.versionNewer('0.10.0', '0.9.9'), true, '10 is more than 9, though "1" sorts before "9"');
  assert.equal(E.versionNewer('1.0.0', '0.99.99'), true);
  assert.equal(E.versionNewer('0.16.0', '0.16.0'), false);
  assert.equal(E.versionNewer('0.15.4', '0.16.0'), false);
  assert.equal(E.versionNewer('nightly', '0.16.0'), false);
  assert.equal(E.versionNewer('0.16', '0.15.0'), false);
});

test('a GitHub release: version, links only to github.com, the page file, notes and date', () => {
  const rel = E.releaseFrom({
    tag_name: 'v0.17.0', html_url: 'https://github.com/navidyazdi/MoneyTimeline/releases/tag/v0.17.0', body: '**Money Timeline 0.17.0**', published_at: '2026-11-06T10:00:00Z',
    assets: [{ name: 'money-timeline-demo.html', browser_download_url: 'https://github.com/x/demo' }, { name: 'money-timeline.html', browser_download_url: 'https://github.com/navidyazdi/MoneyTimeline/releases/download/v0.17.0/money-timeline.html' }],
  });
  assert.deepEqual(rel, { version: '0.17.0', page: 'https://github.com/navidyazdi/MoneyTimeline/releases/tag/v0.17.0', download: 'https://github.com/navidyazdi/MoneyTimeline/releases/download/v0.17.0/money-timeline.html', notes: '**Money Timeline 0.17.0**', date: '2026-11-06' });
  // a link somewhere else is never used
  const bad = E.releaseFrom({ tag_name: '0.17.0', html_url: 'https://evil.example/x', assets: [{ name: 'money-timeline.html', browser_download_url: 'javascript:alert(1)' }] });
  assert.equal(bad.page, ''); assert.equal(bad.download, '');
  assert.equal(E.releaseFrom({ tag_name: 'v0.17.0', draft: true }), null, 'a draft');
  assert.equal(E.releaseFrom({ tag_name: 'v0.17.0', prerelease: true }), null, 'a pre-release');
  assert.equal(E.releaseFrom({ tag_name: 'latest' }), null);
  assert.equal(E.releaseFrom(null), null);
  assert.equal(E.releaseFrom({ tag_name: 'v1.0.0', body: 'x'.repeat(9000) }).notes.length, 6000);
});
