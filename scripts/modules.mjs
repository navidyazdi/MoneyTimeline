// The parts of the app (src/app/*.js) as modules: each one says what it takes from the others (import) and what it
// offers them (export). The build (scripts/assemble.mjs) leaves those lines out and puts the parts into one function,
// so the page is exactly the same; the lines are for people reading the code, and this file keeps them true.
//
//   node scripts/modules.mjs          checks: every name a part uses from another part is imported from that part,
//                                      nothing is imported that isn't used, and what others use is exported
//   node scripts/modules.mjs --fix    writes the import and export lines from what the parts really use
//   node scripts/modules.mjs --map    prints which part uses which
//
// How it reads the code: a small tokenizer (strings, templates, comments and regular expressions are skipped), so no
// outside parser is needed. Top-level names are the ones declared at the top of a part (two spaces in: the parts are
// the body of one function). A name counts as used when it appears outside a property (a.b) or an object key ({ b: 1 }).
// A local variable with the same name as another part's top-level name counts too: that only adds an import.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appParts, read, stripModuleLines } from './assemble.mjs';
export { stripModuleLines };

// the plan's data: saved with the plan, changed only by storage.js (updatePlan)
const PLAN_OWNER = 'storage.js';
const PLAN_FIELDS = new Set(['items', 'scenarios', 'txns', 'rules', 'recurIgnore', 'people', 'notes', 'banners', 'dashboards', 'bookmarks', 'settingsDoc', 'mainStash', 'active']);
const MUTATORS = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin']);

/* ---------- reading the code ---------- */
const KW_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
// tokens: { t: 'id' | 'num' | 'str' | 'p' (punctuation), v, line }
export function tokenize(src) {
  const out = [], stack = [];   // stack: 'b' a brace, 't' a template's ${ … }
  let i = 0, line = 1;
  const n = src.length;
  const prevSig = () => out[out.length - 1];
  const regexOk = () => { const p = prevSig(); return !p || (p.t === 'p' && !/^[)\]}]$/.test(p.v)) || (p.t === 'id' && KW_EXPR.has(p.v)); };
  const push = (t, v) => out.push({ t, v, line });
  // the text of a template, from i (after ` or }) to its end or the next ${
  const template = () => {
    while (i < n) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '\n') line++;
      if (c === '`') { i++; push('str', '`'); return; }
      if (c === '$' && src[i + 1] === '{') { i += 2; stack.push('t'); push('p', '${'); return; }
      i++;
    }
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const end = e < 0 ? n : e + 2; for (let k = i; k < end; k++) if (src[k] === '\n') line++; i = end; continue; }
    if (c === "'" || c === '"') { const q = c; i++; while (i < n && src[i] !== q) { if (src[i] === '\\') i++; i++; } i++; push('str', q); continue; }
    if (c === '`') { i++; template(); continue; }
    if (c === '/' && regexOk()) {   // a regular expression
      i++; let cls = false;
      while (i < n) { const d = src[i]; if (d === '\\') { i += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n') break; i++; }
      i++; while (i < n && /[a-z]/i.test(src[i])) i++;
      push('str', '/');
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) { let j = i + 1; while (j < n && /[\w$]/.test(src[j])) j++; push('id', src.slice(i, j)); i = j; continue; }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) { let j = i + 1; while (j < n && /[\w.]/.test(src[j])) j++; push('num', src.slice(i, j)); i = j; continue; }
    if (c === '?' && src[i + 1] === '.' && !/[0-9]/.test(src[i + 2] || '')) { push('p', '?.'); i += 2; continue; }
    if (c === '.' && src[i + 1] === '.' && src[i + 2] === '.') { push('p', '...'); i += 3; continue; }
    if (c === '=' && src[i + 1] === '>') { push('p', '=>'); i += 2; continue; }
    if (c === '{') { stack.push('b'); push('p', '{'); i++; continue; }
    if (c === '}') { const top = stack.pop(); i++; if (top === 't') { push('p', '}$'); template(); } else push('p', '}'); continue; }
    push('p', c); i++;
  }
  return out;
}

// the names a declaration pattern binds: x, { a, b: c, ...d }, [e, f = 1]
// returns the index just after the pattern
function patternNames(tk, k, names) {
  const t = tk[k];
  if (!t) return k + 1;
  if (t.t === 'id') { names.push(t.v); return k + 1; }
  if (t.v !== '{' && t.v !== '[') return k + 1;
  const obj = t.v === '{', close = obj ? '}' : ']';
  let j = k + 1;
  while (j < tk.length && tk[j].v !== close) {
    const x = tk[j];
    if (x.v === ',' || x.v === '...') { j++; continue; }
    if (obj && x.t === 'id' && tk[j + 1] && tk[j + 1].v === ':') j = patternNames(tk, j + 2, names);   // key: pattern
    else if (x.t === 'id' || x.v === '{' || x.v === '[') j = patternNames(tk, j, names);
    else j++;
    // a default value (= …): skipped up to the next comma or the closing bracket of this pattern
    if (tk[j] && tk[j].v === '=') {
      let d = 0; j++;
      for (; j < tk.length; j++) {
        const y = tk[j];
        if (y.v === '{' || y.v === '[' || y.v === '(' || y.v === '${') d++;
        else if (y.v === '}' || y.v === ']' || y.v === ')' || y.v === '}$') { if (d === 0) break; d--; }
        else if (d === 0 && y.v === ',') break;
      }
    }
  }
  return j + 1;
}

// one part: its top-level names (with the line each statement starts on), the names it uses, its import lines and
// which top-level statements are exported
export function analyzeFile(src) {
  const tk = tokenize(src);
  const top = new Map();   // name -> { line, exported }
  const stmts = [];        // { line, names, exported }
  const imports = [];      // { from, names, line }
  const uses = new Set();
  let depth = 0;
  for (let k = 0; k < tk.length; k++) {
    const t = tk[k];
    if (t.v === '{' || t.v === '(' || t.v === '[' || t.v === '${') { depth++; continue; }
    if (t.v === '}' || t.v === ')' || t.v === ']' || t.v === '}$') { depth--; continue; }
    if (depth !== 0 || t.t !== 'id') continue;
    if (t.v === 'import' && tk[k + 1] && tk[k + 1].v === '{') {
      const names = []; let j = k + 2;
      for (; j < tk.length && tk[j].v !== '}'; j++) if (tk[j].t === 'id') names.push(tk[j].v);
      const from = src.split('\n')[t.line - 1].match(/from '\.\/([\w.-]+)'/);
      imports.push({ from: from ? from[1] : '?', names, line: t.line });
      while (j < tk.length && tk[j].v !== ';') j++;
      k = j;
      continue;
    }
    let exported = false, j = k;
    if (t.v === 'export') { exported = true; j = k + 1; }
    if (tk[j] && tk[j].v === 'async' && tk[j + 1] && tk[j + 1].v === 'function') j++;
    const kw = tk[j] && tk[j].v;
    if (kw === 'function' || kw === 'class' || kw === 'const' || kw === 'let' || kw === 'var') k = j;   // read once, not again at the keyword
    if (kw === 'function' || kw === 'class') {
      const nm = tk[j + 1] && tk[j + 1].v === '*' ? tk[j + 2] : tk[j + 1];
      if (nm && nm.t === 'id') { stmts.push({ line: t.line, names: [nm.v], exported }); top.set(nm.v, { line: t.line, exported }); }
      continue;
    }
    if (kw === 'const' || kw === 'let' || kw === 'var') {
      const names = [];
      let m = j + 1, d = 0;
      m = patternNames(tk, m, names);
      // further declarators: "let a = 1, b = 2;"
      for (; m < tk.length; m++) {
        const x = tk[m];
        if (x.v === '{' || x.v === '(' || x.v === '[' || x.v === '${') d++;
        else if (x.v === '}' || x.v === ')' || x.v === ']' || x.v === '}$') d--;
        else if (d === 0 && x.v === ';') break;
        else if (d === 0 && x.v === ',') m = patternNames(tk, m + 1, names) - 1;
      }
      stmts.push({ line: t.line, names, exported });
      names.forEach(nm => top.set(nm, { line: t.line, exported }));
    }
  }
  // the names it uses: not a property (a.b, a?.b), not an object key ({ b: 1 }), not on an import line
  const importLines = new Set(imports.map(im => im.line));
  for (let k = 0; k < tk.length; k++) {
    const t = tk[k];
    if (t.t !== 'id' || importLines.has(t.line)) continue;
    const pv = tk[k - 1], nx = tk[k + 1];
    if (pv && (pv.v === '.' || pv.v === '?.')) continue;
    if (nx && nx.v === ':' && pv && (pv.v === '{' || pv.v === ',')) continue;
    uses.add(t.v);
  }
  return { top, stmts, imports, uses, tokens: tk };
}

/* ---------- the whole app ---------- */
export function analyze(root) {
  const parts = appParts(root);
  const files = {};
  parts.forEach(f => { files[f] = analyzeFile(read(join(root, 'src/app', f))); });
  const owner = new Map();
  parts.forEach(f => files[f].top.forEach((_, nm) => { if (!owner.has(nm)) owner.set(nm, f); }));
  // what each part needs from the others, and what the others need from it
  const needs = {}, usedBy = {};
  parts.forEach(f => { needs[f] = {}; usedBy[f] = new Set(); });
  parts.forEach(f => files[f].uses.forEach(nm => {
    const o = owner.get(nm);
    if (!o || o === f || files[f].top.has(nm)) return;
    (needs[f][o] = needs[f][o] || []).push(nm);
    usedBy[o].add(nm);
  }));
  Object.values(needs).forEach(m => Object.keys(m).forEach(o => m[o].sort()));
  return { parts, files, owner, needs, usedBy };
}

// what is wrong with the import and export lines, as messages
export function problems(root) {
  const a = analyze(root), out = [];
  for (const f of a.parts) {
    const fi = a.files[f], want = a.needs[f];
    const have = {};
    fi.imports.forEach(im => { (have[im.from] = have[im.from] || []).push(...im.names); });
    for (const o of new Set(Object.keys(want).concat(Object.keys(have)))) {
      const w = new Set(want[o] || []), h = new Set(have[o] || []);
      const missing = [...w].filter(x => !h.has(x)), extra = [...h].filter(x => !w.has(x));
      if (!a.parts.includes(o)) out.push(`${f}: imports from ./${o}, which isn't a part of the app`);
      if (missing.length) out.push(`${f}: uses ${missing.join(', ')} from ${o} without importing ${missing.length > 1 ? 'them' : 'it'}`);
      if (extra.length) out.push(`${f}: imports ${extra.join(', ')} from ${o} but doesn't use ${extra.length > 1 ? 'them' : 'it'}${extra.some(x => a.owner.get(x) !== o) ? ' (or it isn’t declared there)' : ''}`);
    }
    // a part never writes another part's variable (a real module couldn't): it calls a function of the owner instead
    const imported = new Set([].concat(...Object.values(want)));
    const tk = fi.tokens;
    for (let k = 0; k < tk.length; k++) {
      const t = tk[k], nx = tk[k + 1], n2 = tk[k + 2], pv = tk[k - 1];
      if (t.t !== 'id' || !imported.has(t.v) || (pv && (pv.v === '.' || pv.v === '?.'))) continue;
      const writes = nx && ((nx.v === '=' && n2 && n2.v !== '=' && n2.v !== '>') || (/^[-+*/%|&]$/.test(nx.v) && n2 && n2.v === '=') || (nx.v === '+' && n2 && n2.v === '+') || (nx.v === '-' && n2 && n2.v === '-'));
      const declares = pv && ((['const', 'let', 'var'].includes(pv.v)) || pv.v === 'function') || (nx && nx.v === '=>' && (!pv || pv.v !== ')'));
      if (declares) out.push(`${f}:${t.line}: declares its own ${t.v}, which hides ${t.v} from ${a.owner.get(t.v)}: rename one of them`);
      else if (writes) out.push(`${f}:${t.line}: changes ${t.v}, which belongs to ${a.owner.get(t.v)}: give ${a.owner.get(t.v)} a function that does it`);
    }
    // the plan's data in state (what is saved) changes only in storage.js, through updatePlan(): one place to see who
    // changes what (state.items = …, state.txns.push(…), state.people.contacts = … elsewhere is refused)
    if (f !== PLAN_OWNER) {
      for (let k = 0; k + 2 < tk.length; k++) {
        if (!(tk[k].v === 'state' && tk[k + 1].v === '.' && PLAN_FIELDS.has(tk[k + 2].v)) || (tk[k - 1] && (tk[k - 1].v === '.' || tk[k - 1].v === '?.'))) continue;
        // follow .a.b[c] to the end of the path
        let j = k + 3;
        while (j < tk.length) {
          if (tk[j].v === '.' && tk[j + 1] && tk[j + 1].t === 'id' && !MUTATORS.has(tk[j + 1].v)) { j += 2; continue; }
          if (tk[j].v === '[') { let d = 0; for (; j < tk.length; j++) { if (tk[j].v === '[') d++; else if (tk[j].v === ']') { d--; if (!d) break; } } j++; continue; }
          break;
        }
        const nx = tk[j], n2 = tk[j + 1], n3 = tk[j + 2];
        const assign = nx && ((nx.v === '=' && n2 && n2.v !== '=' && n2.v !== '>') || (/^[-+*/%|&?]$/.test(nx.v) && n2 && n2.v === '=' && !(n3 && n3.v === '=')) || ((nx.v === '+' || nx.v === '-') && n2 && n2.v === nx.v));
        const mutate = nx && nx.v === '.' && n2 && MUTATORS.has(n2.v) && n3 && n3.v === '(';
        const del = tk[k - 1] && tk[k - 1].v === 'delete';
        if (assign || mutate || del) out.push(`${f}:${tk[k].line}: changes state.${tk[k + 2].v} directly: use updatePlan({ ${tk[k + 2].v}: … }) from ${PLAN_OWNER}`);
      }
    }
    for (const st of fi.stmts) {
      const used = st.names.filter(nm => a.usedBy[f].has(nm));
      if (used.length && !st.exported) out.push(`${f}:${st.line}: ${used.join(', ')} ${used.length > 1 ? 'are' : 'is'} used by other parts but not exported`);
      if (!used.length && st.exported) out.push(`${f}:${st.line}: exports ${st.names.join(', ')}, which no other part uses`);
    }
  }
  return out;
}

// write the import lines (at the top of each part) and the export words from what the parts really use
export function fix(root) {
  const a = analyze(root);
  for (const f of a.parts) {
    const file = join(root, 'src/app', f), raw = readFileSync(file, 'utf8'), crlf = raw.includes('\r\n');
    let lines = raw.replace(/\r\n/g, '\n').split('\n');
    lines = lines.filter(l => !/^ {2}import \{[^}]*\} from '\.\/[\w.-]+';$/.test(l));
    // which statements to export: re-read without the import lines, so line numbers fit
    const fi = analyzeFile(lines.join('\n'));
    const exp = new Set(fi.stmts.filter(st => st.names.some(nm => a.usedBy[f].has(nm))).map(st => st.line));
    lines = lines.map((l, k) => {
      const plain = l.replace(/^( {2})export (?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/, '$1');
      return exp.has(k + 1) ? plain.replace(/^( {2})(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/, '$1export ') : plain;
    });
    const imps = Object.keys(a.needs[f]).sort((x, y) => a.parts.indexOf(x) - a.parts.indexOf(y)).map(o => `  import { ${a.needs[f][o].join(', ')} } from './${o}';`);
    const out = imps.concat(lines).join('\n');
    writeFileSync(file, crlf ? out.split('\n').join('\r\n') : out);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  if (process.argv.includes('--fix')) { fix(root); console.log('import and export lines written'); }
  else if (process.argv.includes('--map')) {
    const a = analyze(root);
    a.parts.forEach(f => console.log(`${f} <- ${Object.keys(a.needs[f]).map(o => `${o} (${a.needs[f][o].length})`).join(', ') || 'nothing'}`));
  } else {
    const p = problems(root);
    if (p.length) { console.log(p.join('\n')); console.log(`\n${p.length} problem(s). "node scripts/modules.mjs --fix" writes the lines from what the parts use.`); process.exit(1); }
    console.log('the modules\' import and export lines are right');
  }
}
