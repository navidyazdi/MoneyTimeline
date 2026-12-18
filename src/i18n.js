/* Money Timeline: other languages (window.MTI18n).
   The page is written in English. A language is a dictionary from the English text to its translation
   (src/lang-nl.js); MTI18n puts it over the page while the page draws, so the rest of the code stays in English.
   A key is the whole text between two tags. {} in a key stands for a value that is filled in, such as a name,
   a date or an amount; in the translation {} takes the values in the same order, {1}, {2}… in any order.
   Text inside translate="no" (names you typed, notes, banners) is left as it is. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MTI18n = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LANGS = {};          // code -> { exact: Map, pats: [] }
  const ATTRS = ['title', 'placeholder', 'aria-label', 'data-tip', 'alt', 'label'];
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };
  let lang = 'en', cur = null, observer = null, rootEl = null;
  const missing = new Map();   // English text that had no translation (for tests and for finding gaps)

  const norm = s => String(s).replace(/\s+/g, ' ').trim();
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // a key with {} becomes a pattern; the longest fixed part is checked first, so most texts skip the regex
  function compile(key, val) {
    const parts = key.split('{}');
    const fixed = parts.join('');
    if ((fixed.match(/[A-Za-z]/g) || []).length < 2 && !fixed.includes('→')) return null;   // too general to match safely
    return {
      key, val, n: parts.length - 1, len: fixed.length,
      frag: parts.reduce((a, b) => (b.length > a.length ? b : a), ''),
      re: new RegExp('^' + parts.map(reEsc).join('(.*?)') + '$'),
    };
  }

  function add(code, dict) {
    const L = LANGS[code] || (LANGS[code] = { exact: new Map(), pats: [], vals: new Set() });
    Object.keys(dict || {}).forEach(k => {
      const val = dict[k];
      if (!norm(k) || typeof val !== 'string') return;
      L.vals.add(norm(val));
      // a key written with ' also matches the page's ’ (what’s), and the other way round
      new Set([norm(k), norm(k).replace(/'/g, '\u2019'), norm(k).replace(/\u2019/g, "'")]).forEach(key => {
        if (key.includes('{}')) {
          const p = compile(key, val);
          if (!p) return;
          L.pats = L.pats.filter(q => q.key !== key);
          L.pats.push(p);
        } else L.exact.set(key, val);
      });
    });
    L.pats.sort((a, b) => b.len - a.len);
    if (code === lang) cur = L;
  }

  const fill = (val, vals) => {
    let i = 0;
    return val.replace(/\{(\d?)\}/g, (m, d) => { const v = d ? vals[+d - 1] : vals[i++]; return v == null ? '' : v; });
  };
  // English ordinals left in a text: the 24th -> de 24e, or 24ام in Persian
  const ORD = { fa: '$1\u0627\u0645' };
  const ordinals = s => s.replace(/\b(\d{1,2})(st|nd|rd|th)\b/g, ORD[lang] || '$1e');

  // a sentence that started with a capital keeps it when a value moves to the front: “Edit income” -> “Inkomsten bewerken”
  const cap = (en, s) => (/^[A-Z]/.test(en) && /^[a-z]/.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  // the translation of one text, or null when the dictionary doesn't have it
  function lookup(s, depth) {
    const L = cur;
    if (!L) return null;
    const hit = L.exact.get(s);
    if (hit != null) return hit;
    if (depth > 2) return null;
    for (const p of L.pats) {
      if (p.frag && !s.includes(p.frag)) continue;
      const m = p.re.exec(s);
      if (!m) continue;
      // a value never runs over a “ · ” between parts: “Plan expected €5 · Matches the plan” is two texts, not one
      if (!p.key.includes(' · ') && m.slice(1).some(v => v && v.includes(' · '))) continue;
      return cap(s, fill(p.val, m.slice(1).map(v => { const t = v && /[A-Za-z]/.test(v) ? lookup(v.trim(), depth + 1) : null; return t == null ? v : v.replace(v.trim(), t); })));
    }
    return null;
  }

  // remember text without a translation, unless it has no words (amounts, dates, codes)
  // (Dutch month names, short and long, are what the date format gives: not English left over)
  const note = s => { if (s.length < 400 && !(cur && cur.vals.has(s)) && /[A-Za-z]{2,}/.test(s.replace(/\b(jan|feb|mrt|apr|mei|jun|jul|aug|sep|okt|nov|dec|januari|februari|maart|april|juni|juli|augustus|september|oktober|november|december)\b/g, ''))) missing.set(s, (missing.get(s) || 0) + 1); return s; };

  // translate a text, keeping the spaces around it; unknown text comes back unchanged
  function t(s) {
    if (lang === 'en' || !cur || s == null) return s;
    const str = String(s);
    if (!/[A-Za-z]/.test(str)) return str;
    const core = norm(str);
    let tr = lookup(core, 0);
    // texts put together from parts, such as “Regular cost · €600 · 3 nov”: each part on its own
    if (tr == null && core.includes(' · ')) {
      const parts = core.split(' · ').map(p => (/[A-Za-z]/.test(p) ? lookup(p, 0) : p));
      if (parts.some(p => p != null)) tr = parts.map((p, i) => (p == null ? note(core.split(' · ')[i]) : p)).join(' · ');
      else { core.split(' · ').forEach(note); return ordinals(str); }
    }
    // short labels joined with a comma, such as “Current account, november 2026”
    if (tr == null && core.length < 120 && core.includes(', ')) {
      const raw = core.split(', '), parts = raw.map(p => (/[A-Za-z]/.test(p) ? lookup(p, 0) : p));
      if (parts.some((p, i) => p != null && p !== raw[i])) tr = parts.map((p, i) => (p == null ? raw[i] : p)).join(', ');
    }
    if (tr == null) { note(core); return ordinals(str); }
    const lead = str.match(/^\s*/)[0], tail = str.match(/\s*$/)[0];
    return lead + ordinals(tr) + tail;
  }

  const skipped = el => {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (SKIP[e.tagName] || e.getAttribute('translate') === 'no' || e.isContentEditable) return true;
    }
    return false;
  };

  // In a right-to-left language an amount must keep reading left to right inside the sentence: −€55, not €55−.
  // Each amount (with its sign) and each signed number goes between Unicode isolates (LRI … PDI).
  const RTL = { fa: 1 };
  const AMOUNT = /(?<![\w.,\u2066])(?:[\u2212+-]\s?(?:[€$£¥₹]\s?)?\d[\d.,\u00a0\u202f']*(?:mln|mld|[KkMB])?(?:\s?[€$£¥₹]|%)?|[€$£¥₹]\s?[\u2212-]?\d[\d.,\u00a0\u202f']*(?:mln|mld|[KkMB])?|\d[\d.,\u00a0\u202f']*\s?[€$£¥₹])/g;
  const isolate = s => RTL[lang] && /\d/.test(s) ? s.replace(AMOUNT, m => '\u2066' + m + '\u2069') : s;
  function textNode(n) {
    const v = n.nodeValue;
    if (lang === 'en') { if (n.__mtTr != null && v === n.__mtTr) n.nodeValue = n.__mtEn; return; }
    if (n.__mtTr != null && v === n.__mtTr) return;            // already ours
    const p = n.parentElement;
    if (!p || SKIP[p.tagName]) return;
    let tr = /[A-Za-z]/.test(v) && !skipped(p) ? t(v) : v;
    if (!v.includes('\u2066')) tr = isolate(tr);
    if (tr !== v) { n.__mtEn = v; n.__mtTr = tr; n.nodeValue = tr; }
  }
  // a text box's own words (its placeholder, its label) are ours to translate, unlike what you type in it
  const ownAttrs = el => el.tagName === 'TEXTAREA' && el.getAttribute('translate') !== 'no';
  function attrs(el) {
    if (ownAttrs(el) ? skipped(el.parentElement) : skipped(el)) return;
    const store = el.__mtA || (el.__mtA = {});
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const v = el.getAttribute(a), s = store[a];
      if (lang === 'en') { if (s && v === s[1]) el.setAttribute(a, s[0]); continue; }
      if (s && v === s[1]) continue;
      if (!/[A-Za-z]/.test(v)) continue;
      const tr = t(v);
      if (tr !== v) { store[a] = [v, tr]; el.setAttribute(a, tr); }
    }
  }
  function apply(node) {
    if (!node) return;
    if (node.nodeType === 3) { textNode(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
    if (node.nodeType === 1) { if (SKIP[node.tagName]) { if (ownAttrs(node)) attrs(node); return; } attrs(node); }
    const doc = node.ownerDocument || node;
    const w = doc.createTreeWalker(node, 5 /* elements and text */);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === 3) textNode(n);
      else if (n.attributes.length) attrs(n);
    }
  }

  function watch() {
    if (observer || typeof MutationObserver === 'undefined' || !rootEl) return;
    observer = new MutationObserver(recs => {
      for (const r of recs) {
        if (r.type === 'characterData') textNode(r.target);
        else if (r.type === 'attributes') attrs(r.target);
        else r.addedNodes.forEach(apply);
      }
      observer.takeRecords();   // our own changes don't need another pass
    });
    observer.observe(rootEl, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  // switch the page to a language ('en' puts the English back)
  function use(code, root) {
    code = LANGS[code] ? code : 'en';
    rootEl = root || rootEl;
    lang = code;
    cur = code === 'en' ? null : LANGS[code];
    if (observer) { observer.disconnect(); observer = null; }
    if (rootEl) apply(rootEl);
    if (code !== 'en') watch();
    return code;
  }

  return {
    add, use, t, apply, isolate,
    get lang() { return lang; },
    has: code => code === 'en' || !!LANGS[code],
    missing: () => Array.from(missing.keys()),
    clearMissing: () => missing.clear(),
  };
});
