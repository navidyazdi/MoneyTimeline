// Checks that every inline script in the built pages parses.
import { readFileSync, existsSync } from 'node:fs';
let bad = 0;
for (const f of ['dist/money-timeline.html', 'dist/money-timeline-demo.html', 'dist/artifact.html'].filter(f => !f.includes('artifact') || existsSync(f))) {
  const h = readFileSync(f, 'utf8');
  for (const m of h.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/type="application\/json"/.test(m[1]) || /^\s*[{[]/.test(m[2])) continue;
    try { new Function(m[2]); } catch (e) { bad++; console.log(f, e.message); }
  }
}
console.log(bad ? `${bad} script(s) failed to parse` : 'all scripts parse');
process.exit(bad ? 1 : 0);
