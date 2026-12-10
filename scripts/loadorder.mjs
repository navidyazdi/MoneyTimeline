// The parts of the app run one after the other while the page loads (scripts/assemble.mjs puts them into one
// function). A const, let or class can't be used before its line has run, so a part that, while loading, uses one from
// a later part (or calls a function that does) stops the whole app with "Cannot access … before initialization"
// (found 2026-11-06: page-tours.js called isLocked() from vault-ui.js while loading).
// This check finds that before the page does:
//   code that runs while loading = what is at the top of a part, outside function bodies (a function called right away,
//   (() => { … })(), counts as running), and the functions it calls, and the functions those call;
//   a problem = such code using a const, let or class whose declaration comes later.
//
//   node scripts/loadorder.mjs        (test/unit/modules.test.js runs it too)
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appParts, read } from './assemble.mjs';
import { tokenize } from './modules.mjs';

const OPEN = new Set(['{', '(', '[', '${']), CLOSE = new Set(['}', ')', ']', '}$']);

// the index of the token that closes the bracket at k
function closer(tk, k) {
  let d = 0;
  for (let j = k; j < tk.length; j++) { if (OPEN.has(tk[j].v)) d++; else if (CLOSE.has(tk[j].v)) { d--; if (d === 0) return j; } }
  return tk.length - 1;
}
// the function bodies in tk[from..to): [start, end, isIife]; an arrow's expression body ends at a , ; ) ] } of its depth
function bodies(tk, from, to) {
  const out = [];
  for (let k = from; k < to; k++) {
    const t = tk[k];
    let start = -1;
    if (t.v === 'function' || (t.v === 'get' || t.v === 'set' || t.t === 'id') && tk[k + 1] && tk[k + 1].v === '(' && tk[closer(tk, k + 1) + 1] && tk[closer(tk, k + 1) + 1].v === '{' && tk[k - 1] && (tk[k - 1].v === '{' || tk[k - 1].v === ',' || tk[k - 1].v === '}') && t.v !== 'if' && t.v !== 'for' && t.v !== 'while' && t.v !== 'switch' && t.v !== 'catch' && t.v !== 'function') {
      // function f(…) { … } / function (…) { … } / a method in an object or class: m(…) { … }
      let j = k + 1;
      while (j < to && tk[j].v !== '(') j++;
      j = closer(tk, j) + 1;
      if (tk[j] && tk[j].v === '{') start = j;
    } else if (t.v === '=>') {
      if (tk[k + 1] && tk[k + 1].v === '{') start = k + 1;
      else {   // an expression body
        let d = 0, j = k + 1;
        for (; j < to; j++) { const v = tk[j].v; if (OPEN.has(v)) d++; else if (CLOSE.has(v)) { if (d === 0) break; d--; } else if (d === 0 && (v === ',' || v === ';')) break; }
        out.push([k + 1, j, false]);
        k = j - 1;
        continue;
      }
    }
    if (start < 0) continue;
    const end = closer(tk, start);
    // called right away: (function () { … })() or (() => { … })()
    const iife = tk[end + 1] && tk[end + 1].v === ')' && tk[end + 2] && tk[end + 2].v === '(';
    out.push([start, end + 1, iife]);
    k = end;
  }
  return out;
}
// the names used in tk[from..to) by code that runs there (not inside a function body that isn't called right away)
function immediateUses(tk, from, to) {
  const skip = [];
  for (const [s, e, iife] of bodies(tk, from, to)) if (!iife) skip.push([s, e]);
  const uses = [];
  for (let k = from; k < to; k++) {
    const sk = skip.find(([s, e]) => k >= s && k < e);
    if (sk) { k = sk[1] - 1; continue; }
    const t = tk[k], pv = tk[k - 1], nx = tk[k + 1];
    if (t.t !== 'id') continue;
    if (pv && (pv.v === '.' || pv.v === '?.')) continue;
    if (nx && nx.v === ':' && pv && (pv.v === '{' || pv.v === ',')) continue;
    uses.push({ name: t.v, k, line: t.line, call: !!(nx && nx.v === '(') });
  }
  return uses;
}
// names declared inside a body (parameters, const/let/var/function): a local with a top-level name hides it
function localNames(tk, from, to) {
  const names = new Set();
  // the parameters, just before the body: (a, b) { / (a, { b }) => / a =>
  let p = from - 1;
  if (tk[p] && tk[p].v === '=>') p--;
  if (tk[p] && tk[p].v === ')') {
    let d = 0, q = p;
    for (; q >= 0; q--) { if (tk[q].v === ')') d++; else if (tk[q].v === '(') { d--; if (d === 0) break; } }
    for (let m = q + 1; m < p; m++) if (tk[m].t === 'id' && tk[m - 1] && /^[(,{[]$/.test(tk[m - 1].v)) names.add(tk[m].v);
  } else if (tk[p] && tk[p].t === 'id') names.add(tk[p].v);
  for (let k = from; k < to; k++) {
    const t = tk[k];
    if ((t.v === 'const' || t.v === 'let' || t.v === 'var') && tk[k + 1] && tk[k + 1].t === 'id') names.add(tk[k + 1].v);
    if (t.v === 'function' && tk[k + 1] && tk[k + 1].t === 'id') names.add(tk[k + 1].v);
  }
  return names;
}

export function loadOrderProblems(root) {
  const parts = appParts(root);
  const decl = new Map();      // name -> { part, pi, line, k, tdz, body: [from, to] | null, tk }
  const files = parts.map((f, pi) => {
    const src = read(join(root, 'src/app', f));
    const tk = tokenize(src);
    // the top level of the part, one whole statement at a time
    const topRanges = [];   // statements at the top: [from, to)
    for (let k = 0; k < tk.length; k++) {
      const t = tk[k];
      if (CLOSE.has(t.v) || t.v === ';') continue;
      let j = k;
      if (t.v === 'export') j = k + 1;
      if (tk[j] && tk[j].v === 'async') j++;
      const kw = tk[j] && tk[j].v;
      if (kw === 'function' || kw === 'class') {
        const nm = tk[j + 1];
        let b = j + 2; while (b < tk.length && tk[b].v !== '{') b++;
        const e = closer(tk, b);
        if (nm && nm.t === 'id' && !decl.has(nm.v)) decl.set(nm.v, { part: f, pi, line: nm.line, k: j, tdz: kw === 'class', body: [b, e + 1], tk });
        k = e; continue;
      }
      if (kw === 'const' || kw === 'let') {
        // name(s) and the initializer's extent
        let e = j + 1, d = 0;
        for (; e < tk.length; e++) { const v = tk[e].v; if (OPEN.has(v)) d++; else if (CLOSE.has(v)) d--; else if (d === 0 && v === ';') break; }
        const names = [];
        for (let m = j + 1; m < e; m++) {   // the names before each = at depth 0 (a, { b, c }, [d])
          if (tk[m].t === 'id' && (tk[m - 1].v === kw || tk[m - 1].v === ',' || tk[m - 1].v === '{' || tk[m - 1].v === '[') && tk[m + 1] && /^[=,}\]:]$/.test(tk[m + 1].v)) {
            let dd = 0; for (let q = j + 1; q < m; q++) { if (OPEN.has(tk[q].v)) dd++; else if (CLOSE.has(tk[q].v)) dd--; else if (dd === 0 && tk[q].v === '=') { dd = -99; break; } }
            if (dd !== -99) names.push(tk[m].v);
          }
        }
        // an arrow function: its body runs when called
        const eq = tk.slice(j, e).findIndex(x => x.v === '=') + j;
        const arrow = tk.slice(eq, e).findIndex(x => x.v === '=>');
        for (const nm of names) if (!decl.has(nm)) decl.set(nm, { part: f, pi, line: tk[j].line, k: j, tdz: true, body: arrow >= 0 ? [eq + arrow + 1, e] : null, tk });
        topRanges.push([eq + 1, e]);   // the initializer runs while loading (an arrow's body is skipped as a function body)
        k = e; continue;
      }
      if (kw === 'import') { while (k < tk.length && tk[k].v !== ';') k++; continue; }
      // any other statement at the top: it runs while loading
      let e = k, d = 0;
      for (; e < tk.length; e++) { const v = tk[e].v; if (OPEN.has(v)) d++; else if (CLOSE.has(v)) { if (d === 0) break; d--; if (d === 0 && v === '}' && !(tk[e + 1] && /^[.)(,;]$/.test(tk[e + 1].v))) { e++; break; } } else if (d === 0 && v === ';') { e++; break; } }
      topRanges.push([k, e]);
      k = e - 1;
    }
    return { f, pi, tk, topRanges };
  });

  const out = [], seen = new Set();
  // what a call to fn uses while it runs, followed into the functions it calls
  function follow(name, at, chain, visited) {
    const d = decl.get(name);
    if (!d || !d.body || visited.has(name)) return;
    visited.add(name);
    const locals = localNames(d.tk, d.body[0], d.body[1]);
    for (const u of immediateUses(d.tk, d.body[0], d.body[1])) {
      if (locals.has(u.name)) continue;
      check(u.name, at, chain.concat(name));
      if (u.call) follow(u.name, at, chain.concat(name), visited);
    }
  }
  function check(name, at, chain) {
    const d = decl.get(name);
    if (!d || !d.tdz) return;
    if (d.pi < at.pi || (d.pi === at.pi && d.k < at.k)) return;   // declared before: fine
    const key = `${at.f}:${at.line}:${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    const via = chain.length ? ` (through ${chain.map(c => c + '()').join(' → ')})` : '';
    out.push(`${at.f}:${at.line}: uses ${name} while the page loads${via}, but ${name} is declared later, in ${d.part}:${d.line}: run it after loading (an event, queueMicrotask) or move it`);
  }
  for (const fi of files) {
    for (const [s, e] of fi.topRanges) {
      for (const u of immediateUses(fi.tk, s, e)) {
        const at = { f: fi.f, pi: fi.pi, k: u.k, line: u.line };
        check(u.name, at, []);
        if (u.call) follow(u.name, at, [], new Set());
      }
    }
  }
  return out;
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const probs = loadOrderProblems(ROOT);
  if (!probs.length) { console.log('nothing runs before what it needs has loaded'); process.exit(0); }
  probs.forEach(p => console.log(p));
  console.log(`\n${probs.length} problem(s).`);
  process.exit(1);
}
