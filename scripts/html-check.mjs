// Checks that the page builds HTML safely (src/html.js), in every file of src/app:
//   tag     a template literal with HTML in it must be html`…`: it escapes what goes in
//   raw     a quoted string with HTML in it must be the app's own markup, marked raw('…')
//   double  no esc() inside html`…`: html`` escapes already, so it would show &amp;amp;
//   join    no .join('') inside html`…`: pass the list itself (a joined list is a string, so it would be escaped)
//   list    no list (rows.map(…)) put straight into innerHTML: wrap it in html`…` or join(…), or the page shows commas
// A line with the comment html-check-ignore is skipped (for text that isn't shown as HTML, like a whole page file).
// Run: node scripts/html-check.mjs   (the build and test/unit/html.test.js run it too)
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from './modules.mjs';

const HTML_RE = /<[a-zA-Z!/]/;
const KW_EXPR = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);

export function checkSource(src, file) {
  const probs = [];
  const n = src.length;
  const lineAt = pos => { let l = 1; for (let k = 0; k < pos && k < n; k++) if (src[k] === '\n') l++; return l; };
  const ignored = pos => { const s = src.lastIndexOf('\n', pos - 1) + 1, e = src.indexOf('\n', pos); return src.slice(s, e < 0 ? n : e).includes('html-check-ignore'); };
  const add = (rule, pos, text) => { if (!ignored(pos)) probs.push({ file, line: lineAt(pos), rule, text: text.replace(/\s+/g, ' ').slice(0, 90) }); };
  // the last significant tokens, to tell a regular expression from a division, and to see raw( and html`
  const last = [];
  const sig = (t, v) => { last.push({ t, v }); if (last.length > 3) last.shift(); };
  const prev = (k = 1) => last[last.length - k];
  const regexOk = () => { const p = prev(); return !p || (p.t === 'p' && !/^[)\]}]$/.test(p.v)) || (p.t === 'id' && KW_EXPR.has(p.v)); };

  // code from i until the brace that closes it (depth 0) or the end; returns the index after it
  function code(i, untilBrace) {
    let depth = 0;
    while (i < n) {
      const c = src[i];
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === "'" || c === '"') {
        const start = i; i++;
        let s = '';
        while (i < n && src[i] !== c) { if (src[i] === '\\') { s += src[i] + src[i + 1]; i += 2; continue; } s += src[i]; i++; }
        i++;
        const isRawArg = prev() && prev().v === '(' && prev(2) && prev(2).v === 'raw';
        if (HTML_RE.test(s) && !isRawArg) add('raw', start, c + s + c);
        sig('str', c);
        continue;
      }
      if (c === '`') {
        const tagged = prev() && prev().t === 'id' && prev().v === 'html';
        i = template(i, tagged);
        sig('str', '`');
        continue;
      }
      if (c === '/' && regexOk()) {
        i++; let cls = false;
        while (i < n) { const d = src[i]; if (d === '\\') { i += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n') break; i++; }
        i++; while (i < n && /[a-z]/i.test(src[i])) i++;
        sig('str', '/');
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) { let j = i + 1; while (j < n && /[\w$]/.test(src[j])) j++; sig('id', src.slice(i, j)); i = j; continue; }
      if (/[0-9]/.test(c)) { let j = i + 1; while (j < n && /[\w.]/.test(src[j])) j++; sig('num', src.slice(i, j)); i = j; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '{') depth++;
      if (c === '}') { if (untilBrace && depth === 0) return i + 1; depth--; }
      sig('p', c);
      i++;
    }
    return i;
  }
  // a template literal from its ` ; returns the index after its closing `
  function template(i, tagged) {
    const start = i;
    i++;
    let text = '';
    const exprs = [];
    while (i < n && src[i] !== '`') {
      if (src[i] === '\\') { text += src[i] + src[i + 1]; i += 2; continue; }
      if (src[i] === '$' && src[i + 1] === '{') {
        const es = i + 2;
        last.length = 0; sig('p', '(');   // an expression starts
        i = code(es, true);
        exprs.push({ pos: es, src: src.slice(es, i - 1).trim() });
        continue;
      }
      text += src[i]; i++;
    }
    i++;
    if (!tagged && HTML_RE.test(text)) add('tag', start, '`' + text + '`');
    if (tagged) for (const e of exprs) {
      if (/^esc\(/.test(e.src)) add('double', e.pos, e.src);
      if (/\.join\(\s*(''|"")\s*\)$/.test(e.src)) add('join', e.pos, e.src);
    }
    return i;
  }
  code(0, false);
  // list: el.innerHTML = rows.map(…) puts a list straight into the page, and the browser joins it with commas
  // (found 2026-11-06 after 0.21.0: commas between the chips in What if and the rows of Your last changes)
  const tk = tokenize(src);
  for (let k = 0; k + 1 < tk.length; k++) {
    if (!(tk[k].v === 'innerHTML' || tk[k].v === 'outerHTML') || !(tk[k - 1] && tk[k - 1].v === '.')) continue;
    const eq = tk[k + 1], eq2 = tk[k + 2];
    if (!(eq.v === '=' && eq2 && eq2.v !== '=') && !(eq.v === '+' && eq2 && eq2.v === '=')) continue;
    let d = 0;
    for (let j = k + 2; j < tk.length; j++) {
      const v = tk[j].v;
      if (v === '(' || v === '[' || v === '{' || v === '${') d++;
      else if (v === ')' || v === ']' || v === '}' || v === '}$') { if (d === 0) break; d--; }
      else if (d === 0 && (v === ';' || v === ',')) break;
      else if (d === 0 && v === '.' && tk[j + 1] && /^(map|filter|flatMap|slice|concat)$/.test(tk[j + 1].v) && tk[j + 2] && tk[j + 2].v === '(') {
        // joined right away (.map(…).join('')) is a string: fine
        let e = j + 2, dd = 0;
        for (; e < tk.length; e++) { if (tk[e].v === '(') dd++; else if (tk[e].v === ')') { dd--; if (!dd) break; } }
        if (tk[e + 1] && tk[e + 1].v === '.' && tk[e + 2] && /^(join|map|filter|slice|reverse)$/.test(tk[e + 2].v)) { if (tk[e + 2].v === 'join') break; j = e; continue; }
        const line = tk[k].line, pos = src.split('\n').slice(0, line - 1).join('\n').length + 1;
        if (!ignored(pos)) probs.push({ file, line, rule: 'list', text: src.split('\n')[line - 1].trim().slice(0, 90) });
        break;
      }
    }
  }
  return probs;
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export function checkAll(root = ROOT) {
  const dir = join(root, 'src', 'app');
  return readdirSync(dir).filter(f => f.endsWith('.js')).sort().flatMap(f => checkSource(readFileSync(join(dir, f), 'utf8'), 'src/app/' + f));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const probs = checkAll();
  const byFile = process.argv.includes('--count');
  if (!probs.length) { console.log('the page builds its HTML safely'); process.exit(0); }
  if (byFile) { const c = {}; probs.forEach(p => { c[p.file] = (c[p.file] || 0) + 1; }); console.log(Object.entries(c).sort((a, b) => b[1] - a[1]).map(([f, k]) => k + ' ' + f).join('\n')); }
  else probs.forEach(p => console.log(`${p.file}:${p.line} [${p.rule}] ${p.text}`));
  const rules = { tag: 'HTML in a template needs html`…`', raw: 'HTML in a quoted string needs raw(\'…\')', double: 'no esc() inside html`…`', list: 'put a list into innerHTML through html`…` or join(…)', join: 'pass the list, not .join(\'\'), inside html`…`' };
  console.log(`\n${probs.length} problem(s). ` + [...new Set(probs.map(p => p.rule))].map(r => rules[r]).join('; ') + '. See src/html.js.');
  process.exit(1);
}
