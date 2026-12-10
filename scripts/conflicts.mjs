// Finds what a merge leaves behind when a conflict wasn't resolved: lines starting with <<<<<<<, ======= or >>>>>>>
// (found 2026-11-07: src/app.css was committed with them once; the page still built, so nothing noticed).
// The build stops on them; test/unit/conflicts.test.js runs this too.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARK = /^(<{7}|>{7})( |$)|^={7}$/;
export const markersIn = text => text.split(/\r?\n/).map((l, k) => MARK.test(l) ? k + 1 : 0).filter(Boolean);

const DIRS = ['src', 'scripts', 'server', 'test', 'demos', 'docs', '.github'];
const FILES = /\.(m?js|css|html|json|md|ya?ml)$/;
export function conflictMarkers(root) {
  const out = [];
  const walk = d => {
    let names = [];
    try { names = readdirSync(d); } catch (e) { return; }
    for (const n of names) {
      if (n === 'node_modules' || n.startsWith('.')) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (FILES.test(n)) markersIn(readFileSync(p, 'utf8')).forEach(line => out.push(`${relative(root, p).replace(/\\/g, '/')}:${line}`));
    }
  };
  DIRS.forEach(d => walk(join(root, d)));
  ['package.json', 'docker-compose.yml', 'Dockerfile'].forEach(f => { try { markersIn(readFileSync(join(root, f), 'utf8')).forEach(line => out.push(`${f}:${line}`)); } catch (e) { /* not there */ } });
  return out;
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const m = conflictMarkers(ROOT);
  if (!m.length) { console.log('no merge conflicts left in the files'); process.exit(0); }
  m.forEach(x => console.log(x + ': a merge conflict marker'));
  process.exit(1);
}
