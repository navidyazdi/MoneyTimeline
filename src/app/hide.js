  import { $, onAction, splitAmounts } from './core.js';
  import { CFG } from './state.js';
  import { toast } from './actions.js';
  /* ---------- Hide amounts: blur the money on screen (to show your screen to a friend) ----------
     The class `hide-amounts` on <html> blurs everything marked `.amt` (CSS at the end of app.css). Money is found by its
     shape (splitAmounts in ui.js): while the mode is on, a MutationObserver wraps the money in each new piece of text in
     <span class="amt">, or, inside a chart (SVG), marks the <text> it sits in. Nothing is changed when the mode is off. */
  const HIDE_KEY = 'money-timeline-hide-amounts';
  let hideAmounts = false;
  let obs = null;
  const NO_AMT = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, SELECT: 1, OPTION: 1, NOSCRIPT: 1 };
  const marks = () => { const c = CFG || {}; const out = [c.currency]; try { const p = new Intl.NumberFormat(c.locale, { style: 'currency', currency: c.currency }).formatToParts(0).find(x => x.type === 'currency'); if (p) out.push(p.value); } catch (e) { /* ignore */ } return out.filter(Boolean); };

  function markText(n, extra) {
    const p = n.parentNode;
    if (!p || p.nodeType !== 1 || NO_AMT[p.tagName] || p.classList.contains('amt')) return;
    const v = n.nodeValue;
    if (!v || !/\d/.test(v)) return;
    const parts = splitAmounts(v, extra);
    if (!parts.some(x => x.amt)) return;
    if (typeof SVGElement !== 'undefined' && p instanceof SVGElement) { p.classList.add('amt'); return; }
    const frag = document.createDocumentFragment();
    parts.forEach(x => {
      if (!x.amt) { frag.appendChild(document.createTextNode(x.text)); return; }
      const s = document.createElement('span'); s.className = 'amt'; s.textContent = x.text; frag.appendChild(s);
    });
    p.replaceChild(frag, n);
  }
  function markIn(node, extra) {
    if (node.nodeType === 3) { markText(node, extra); return; }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1 && NO_AMT[node.tagName]) return;
    const w = document.createTreeWalker(node, 4 /* text */), list = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) list.push(n);   // collect first: marking changes the tree
    list.forEach(n => markText(n, extra));
  }
  function watch() {
    if (obs || typeof MutationObserver === 'undefined') return;
    obs = new MutationObserver(recs => {
      const extra = marks();
      for (const r of recs) {
        if (r.type === 'characterData') markText(r.target, extra);
        else r.addedNodes.forEach(n => markIn(n, extra));
      }
      obs.takeRecords();   // our own wrapping needs no second pass
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  }
  function showHide() {
    document.documentElement.classList.toggle('hide-amounts', hideAmounts);
    const b = $('#hideBtn');
    if (b) {
      b.setAttribute('aria-pressed', String(hideAmounts));
      const t = hideAmounts ? 'Show amounts (Alt+H)' : 'Hide amounts (Alt+H)';
      b.title = t; b.setAttribute('aria-label', hideAmounts ? 'Show amounts' : 'Hide amounts');
    }
  }
  function setHideAmounts(on, remember) {
    hideAmounts = !!on;
    showHide();
    if (hideAmounts) { markIn(document.body, marks()); watch(); } else if (obs) { obs.disconnect(); obs = null; }
    if (remember !== false) { try { if (hideAmounts) localStorage.setItem(HIDE_KEY, '1'); else localStorage.removeItem(HIDE_KEY); } catch (e) { /* ignore */ } }
  }
  onAction('hide-amounts', () => { setHideAmounts(!hideAmounts); });
  document.addEventListener('keydown', ev => {
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && (ev.code === 'KeyH' || ev.key === 'h' || ev.key === 'H')) { ev.preventDefault(); setHideAmounts(!hideAmounts); toast(hideAmounts ? 'Amounts hidden' : 'Amounts shown'); }
  });
  // still on after a reload; the plan is drawn a moment later, the observer catches it
  queueMicrotask(() => { let on = false; try { on = localStorage.getItem(HIDE_KEY) === '1'; } catch (e) { /* ignore */ } if (on) setHideAmounts(true, false); });
