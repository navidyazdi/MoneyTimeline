// Puts the newly built app into your local page file and keeps the plan saved inside it.
// A copy of the old file is kept next to it first.
// Usage: node scripts/install-local.mjs ../money-timeline-local.html
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];
if (!target) { console.error('Usage: node scripts/install-local.mjs <page file>'); process.exit(1); }
const app = readFileSync(join(root, 'dist/money-timeline.html'), 'utf8');
const version = (app.match(/version: '([\d.]+)'/) || [])[1];
const TAG = '<script type="application/json" id="mt-data">';

let block = '';
if (existsSync(target)) {
  const old = readFileSync(target, 'utf8');
  const at = old.lastIndexOf(TAG);
  if (at >= 0) {
    const end = old.indexOf('</script>', at);
    block = old.slice(at + TAG.length, end);
    const d = JSON.parse(block);   // stop here rather than write a broken plan
    console.log(d.encrypted ? `plan found: encrypted, saved ${d.savedAt || 'unknown'}` : `plan found: ${Array.isArray(d.items) ? d.items.length : 0} items, saved ${d.savedAt || 'unknown'}`);
  }
  const oldVersion = (old.match(/version: '([\d.]+)'/) || [])[1] || 'old';
  const backup = join(dirname(target), basename(target, '.html') + `.before-${version}.from-${oldVersion}.html`);
  copyFileSync(target, backup);
  console.log('backup:', backup);
}
writeFileSync(target, app.replace(/\s*$/, '\n') + (block ? TAG + block + '</script>\n' : ''));
console.log(`installed ${version} into ${target}`);
