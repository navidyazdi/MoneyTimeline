  import { E, NOW, html } from './core.js';
  /* ---------- state ---------- */
  export const state = {
    mode: 'loading',
    settingsDoc: null,
    items: [],
    tab: 'overview',
    kindTab: 'income',
    sel: null,
    selDay: null,
    notes: [],
    banners: [],
    dashboards: [],
    bookmarks: [],
    recurIgnore: [],   // regular payments from the bank you said aren't regular (engine.js: recurringPayments)   // your dashboards (query.js: normDashboards), saved with the plan
    sort: {},
    ledgerOpen: {},   // groups opened in Month by month; all closed at first

    showAllEvents: false,
    showAllAgenda: false,
    pendingImport: null,
    c: null,
    c2: null,
    scenarios: [],
    active: 'main',
    mainStash: null,
    compareWith: '',
    txns: [],
    rules: [],
    draftOffer: null,
    actMonth: null,
    actCat: '',
    actAcct: '',        // the Bank page: show one account's transactions (0.33)
    csv: null,
    catRenaming: null,
    log: [],            // change history: one event per saved change (see engine.js)
    nextLabel: null,    // a name for the next event, for big actions like undo or loading the demo
    showAllChanges: false,
    people: { contacts: [], entries: [] },   // optional People feature (Settings, Features)
    peopleFilter: '',
  };

  export const normSettings = d => E.normSettings(d, NOW);
  export const settings = () => normSettings(state.settingsDoc);
  // a category's icon (emoji): yours, the app's own, or a guess from its name (engine catIconFor); remembered per settings
  let iconsOf = { doc: undefined, cats: null };
  export const catIcon = name => { if (iconsOf.doc !== state.settingsDoc) iconsOf = { doc: state.settingsDoc, cats: settings().categories }; return E.catIconFor(iconsOf.cats, name); };
  // a category's name with its icon in front
  export const catLabel = name => { const i = catIcon(name); return i ? html`<span class="cat-ico" aria-hidden="true">${i}</span>${name}` : html`${name}`; };
  export let CFG = normSettings(null);
  // the settings in use for this drawing of the page
  export function refreshCfg() { CFG = settings(); return CFG; }

  /* ---------- number formatting & parsing ---------- */
  let FMT = null, SEPS = null;
  function fmts() {
    const key = CFG.currency + '|' + CFG.locale;
    if (FMT && FMT.key === key) return FMT;
    const loc = CFG.locale;
    const mk = o => { try { return new Intl.NumberFormat(loc, Object.assign({ style: 'currency', currency: CFG.currency }, o)); } catch (e) { return new Intl.NumberFormat(loc, Object.assign({ style: 'currency', currency: 'EUR' }, o)); } };
    FMT = {
      key,
      money: mk({ maximumFractionDigits: 0, minimumFractionDigits: 0 }),
      signed: mk({ maximumFractionDigits: 0, minimumFractionDigits: 0, signDisplay: 'exceptZero' }),
      compact: mk({ notation: 'compact', maximumFractionDigits: 1 }),
      exact: mk({ maximumFractionDigits: 2, minimumFractionDigits: 0 }),
      cents: mk({ maximumFractionDigits: 2, minimumFractionDigits: 2 }),
      plain: new Intl.NumberFormat(loc, { maximumFractionDigits: 0 }),
      splain: new Intl.NumberFormat(loc, { maximumFractionDigits: 0, signDisplay: 'exceptZero' }),
      dec1: new Intl.NumberFormat(loc, { maximumFractionDigits: 1, minimumFractionDigits: 1 }),
    };
    return FMT;
  }
  function numSeps() {
    if (SEPS && SEPS.loc === CFG.locale) return SEPS;
    const parts = new Intl.NumberFormat(CFG.locale).formatToParts(1234567.5);
    const g = parts.find(p => p.type === 'group'), d = parts.find(p => p.type === 'decimal');
    SEPS = { loc: CFG.locale, group: g ? g.value : ',', decimal: d ? d.value : '.' };
    return SEPS;
  }
  const r0 = v => { const r = Math.round(v); return r === 0 ? 0 : r; };
  const minus = s => s.replace('-', '−');
  export const money = v => minus(fmts().money.format(r0(v)));
  // to the cent: whole amounts without decimals (€1,200), others with two (€134.50, not €134.5)
  export const exact = v => { const r = Math.round(v * 100) / 100; return minus((Number.isInteger(r) ? fmts().exact : fmts().cents).format(r)); };
  export const signed = v => minus(fmts().signed.format(r0(v)));
  export const compact = v => minus(fmts().compact.format(Math.abs(v) < 0.5 ? 0 : v));
  export const plain = v => minus(fmts().plain.format(r0(v)));
  export const splain = v => minus(fmts().splain.format(r0(v)));
  export const dec1 = v => fmts().dec1.format(v);
  export const pct = v => Number.isFinite(v) ? Math.round(v * 100) + '%' : '—';
  // a number that a double-click (or double-tap) explains (see engine.js: explain)
  export const xa = spec => ` data-x="${String(JSON.stringify(spec)).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`;

  // Text inputs that hold amounts: grouped while typing, parsed with the chosen number format.
  export function parseAmount(s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return NaN;
    const S = numSeps();
    let t = s.replace(/[\s  ]/g, '').replace(/[^\d.,\-−]/g, '');
    const neg = /^[-−]/.test(t);
    t = t.replace(/[-−]/g, '');
    if (S.decimal === ',') {
      if (S.group === '.') t = t.replace(/\./g, '');
      t = t.replace(',', '.').replace(/,/g, '');
    } else {
      t = t.replace(/,/g, '');
    }
    const n = parseFloat(t);
    return Number.isFinite(n) ? (neg ? -n : n) : NaN;
  }
  export const pa = s => { const n = parseAmount(s); return Number.isFinite(n) ? n : 0; };
  export function fmtInputNum(n, dec) {
    if (!Number.isFinite(n)) return '';
    return new Intl.NumberFormat(CFG.locale, { maximumFractionDigits: dec == null ? 2 : dec, useGrouping: true }).format(n);
  }
  export function liveFormat(el) {
    const S = numSeps();
    const maxDec = Math.max(0, +el.dataset.dec || 0);
    const allowNeg = el.dataset.neg === '1';
    const typed = el.value;
    const caret = el.selectionStart == null ? typed.length : el.selectionStart;
    let before = 0, seenDec = false, neg = false, ints = '', decs = '';
    for (let i = 0; i < typed.length; i++) {
      const ch = typed[i];
      let kept = false;
      if (ch >= '0' && ch <= '9') {
        if (seenDec) { if (decs.length < maxDec) { decs += ch; kept = true; } } else { ints += ch; kept = true; }
      } else if (maxDec > 0 && !seenDec && (ch === S.decimal || (S.decimal === ',' && S.group !== '.' && ch === '.'))) {
        seenDec = true; kept = true;
      } else if (allowNeg && (ch === '-' || ch === '−') && !neg && ints === '' && !seenDec) {
        neg = true;
      }
      if (kept && i < caret) before++;
    }
    ints = ints.replace(/^0+(?=\d)/, '');
    const out = (neg ? '-' : '') + ints.replace(/\B(?=(\d{3})+(?!\d))/g, S.group) + (seenDec ? S.decimal + decs : '');
    if (out === typed) return;
    el.value = out;
    let pos = 0;
    if (before > 0) {
      let seen = 0;
      for (; pos < out.length; pos++) {
        const ch = out[pos];
        if ((ch >= '0' && ch <= '9') || ch === S.decimal) { seen++; if (seen === before) { pos++; break; } }
      }
    } else pos = neg ? 1 : 0;
    try { el.setSelectionRange(pos, pos); } catch (e) { /* not supported */ }
  }

  export function potName(id) { const p = state.items.find(x => x.id === id); return p ? p.name : 'budget pot'; }
  export function noteOf(r) {
    const it = r.item;
    if (r.group === 'extra' || r.group === 'spend') {
      if (r.acct && r.acct.startsWith('pot:')) return (r.group === 'extra' ? 'into ' : 'from ') + potName(r.acct.slice(4));
      if (it.kind === 'goal' || (it.src && state.items.some(x => x.id === it.src && x.kind === 'goal'))) return 'goal, from savings';
      if (it.virtual) return 'agenda';
      return r.acct === 'savings' ? (r.group === 'extra' ? 'into savings' : 'from savings') : '';
    }
    if (r.group === 'costs') return it.category || '';
    if (r.group === 'budget') return 'budget pot';
    if (r.group === 'loans') return 'loan';
    if (r.group === 'debts') return 'debt';
    if (r.group === 'saved' && it.kind === 'goal') return 'goal';
    return '';
  }
  // Day-level view of one month (see engine.js); each row also gets the short note shown next to it
  export function runningFor(c, i) {
    const run = E.runningFor(c, i);
    run.rows.forEach(e => { e.note = noteOf(e); });
    return run;
  }
