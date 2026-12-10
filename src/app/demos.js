  import { $, E, html, raw } from './core.js';
  import { settings, state } from './state.js';
  import { applyPayload, persistLocal } from './storage.js';
  import { render } from './overview.js';
  import { arm, setTab, toast } from './actions.js';
  /* ---------- demo plans: the classic family built in, and the wizard that builds one from the demo library ---------- */
  function localDemo(p) {
    if (MTI18n.lang === 'en') return p;
    const t = s => (typeof s === 'string' ? MTI18n.t(s) : s);
    const items = list => (list || []).forEach(i => { i.name = t(i.name); if (i.note) i.note = t(i.note); });
    items(p.items);
    (p.scenarios || []).forEach(sc => { sc.name = t(sc.name); items(sc.items); });
    const pe = p.people || {};
    (pe.contacts || []).forEach(c => { c.name = t(c.name); });
    (pe.entries || []).forEach(e => { if (e.note) e.note = t(e.note); });
    return p;
  }
  export function loadDemo(payload, what) {
    payload = localDemo(payload);
    const go = () => {
      state.nextLabel = 'Loaded the demo plan';
      applyPayload(Object.assign({}, payload, { dashboards: state.dashboards, bookmarks: state.bookmarks }));   // your dashboards stay
      state.sel = null; state.selDay = null;
      setTab('overview'); render(); persistLocal();
      toast(`Demo plan loaded: ${what}. Use “Clear examples” to start your own.`);
    };
    // never replace a real plan without asking: your own items, bank transactions, People, notes, banners or scenarios
    // (found in a review, 2026-11-05: only items were looked at)
    const own = state.items.some(i => !i.example) || (state.mainStash && state.mainStash.items.some(i => !i.example))
      || state.txns.some(t => !E.isDemoId(t.id)) || state.scenarios.some(s => !E.isDemoId(s.id)) || state.notes.length || state.banners.length
      || state.people.contacts.some(c => !E.isDemoId(c.id)) || state.people.entries.some(e => !E.isDemoId(e.id));
    if (own) arm(null, 'Replace with the demo', go, { title: 'Replace your plan with the demo?', body: `This will replace your current plan with ${what}. You can undo it under Change history, or download a backup first to be safe.` }); else go();
  }
  export const demoDlg = $('#demoDlg');
  // next to the page first (the Docker app, the online page), then GitHub (once the repository is public); see demos/README.md
  const DEMO_SOURCES = ['demos/library.json', 'https://raw.githubusercontent.com/navidyazdi/MoneyTimeline/main/demos/library.json'];
  const DEMO = { lib: null, ans: {}, order: [] };
  // the library's translations, only for its own text (names, questions, answers), never for the app's own words: a copy
  // from the internet could otherwise reword any button (found in a review, 2026-11-05)
  function libraryTranslations(j) {
    const own = new Set();
    const walk = v => { if (typeof v === 'string') own.add(v); else if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') Object.keys(v).forEach(k => { if (k !== 'translations') walk(v[k]); }); };
    walk(j);
    const tr = j.translations && typeof j.translations === 'object' ? j.translations : {};
    return Object.keys(tr).filter(c => /^[a-z]{2}$/.test(c) && tr[c] && typeof tr[c] === 'object').map(c => {
      const out = {};
      // its own text, and "Question: {}" (an answer, as the wizard shows it) for its own questions
      const mine = k => own.has(k) || (/^(.+): \{\}$/.test(k) && own.has(k.slice(0, -4) + '?'));
      Object.keys(tr[c]).forEach(k => { if (mine(k) && typeof tr[c][k] === 'string' && tr[c][k].length <= 300) out[k] = tr[c][k]; });
      return [c, out];
    });
  }
  async function demoLibrary() {
    if (DEMO.lib) return DEMO.lib;
    for (const u of DEMO_SOURCES) {
      try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); if (j && j.format === 1 && Array.isArray(j.blocks)) { libraryTranslations(j).forEach(([c, tr]) => MTI18n.add(c, tr)); return (DEMO.lib = j); } } } catch (e) { /* the next source */ }
    }
    return null;
  }
  export async function openDemoWizard() {
    DEMO.ans = {}; DEMO.order = [];
    $('#demoStep').innerHTML = raw('<p class="muted">Loading the demos…</p>');
    $('#demoBack').hidden = true; $('#demoNext').hidden = true;
    if (!demoDlg.open) { if (typeof demoDlg.showModal === 'function') demoDlg.showModal(); else demoDlg.setAttribute('open', ''); }
    if (!(await demoLibrary())) {
      $('#demoStep').innerHTML = raw('<p>The demo library couldn’t be loaded: it comes from the app’s own server or from GitHub, and neither answered (no internet, or the page was opened as a file).</p><p>The <b>classic demo</b>, a made-up family, is built in and works without internet.</p>');
      return;
    }
    renderDemoStep();
  }
  const demoNextQ = () => E.demoQuestions(DEMO.lib, DEMO.ans).find(q => DEMO.ans[q.id] === undefined);
  function renderDemoStep() {
    const q = demoNextQ(), asked = E.demoQuestions(DEMO.lib, DEMO.ans);
    const steps = html`<div class="demo-steps" aria-hidden="true">${asked.map(x => html`<i class="${DEMO.ans[x.id] !== undefined ? 'on' : ''}"></i>`)}</div>`;
    $('#demoBack').hidden = !DEMO.order.length;
    $('#demoNext').hidden = false;
    if (q) {
      $('#demoNext').textContent = 'Next';
      $('#demoStep').innerHTML = html`${steps}<fieldset class="demo-q"><legend>${q.title}</legend><div class="demo-opts">${q.options.map(o => html`<label class="demo-opt"><input type="radio" name="demoAns" value="${o.value}"><span><b>${o.label}</b>${o.hint ? html`<small>${o.hint}</small>` : ''}</span></label>`)}</div></fieldset>`;
      const first = $('#demoStep input'); if (first) first.focus();
    } else {
      const p = E.composeDemo(DEMO.lib, DEMO.ans, new Date(), settings());
      $('#demoNext').textContent = 'Load this demo';
      $('#demoStep').innerHTML = html`${steps}<p><b>Your demo plan</b>, with ${p.items.length} made-up items:</p><ul class="demo-sum">${E.demoTitle(DEMO.lib, DEMO.ans).split(' · ').map(t => html`<li>${t}</li>`)}</ul>`;
      $('#demoNext').focus();
    }
  }
  // choosing an answer moves on to the next question
  $('#demoStep').addEventListener('change', ev => {
    const q = demoNextQ(); if (!q || ev.target.name !== 'demoAns') return;
    DEMO.ans[q.id] = ev.target.value; DEMO.order.push(q.id);
    renderDemoStep();
  });
  $('#demoBack').addEventListener('click', () => { const id = DEMO.order.pop(); if (id) delete DEMO.ans[id]; renderDemoStep(); });
  $('#demoForm').addEventListener('submit', ev => {
    ev.preventDefault();
    if (!DEMO.lib) return;
    const q = demoNextQ();
    if (q) { const sel = $('#demoStep input:checked'); if (sel) { DEMO.ans[q.id] = sel.value; DEMO.order.push(q.id); renderDemoStep(); } return; }
    const payload = E.composeDemo(DEMO.lib, DEMO.ans, new Date(), settings());
    demoDlg.close();
    loadDemo(payload, 'made-up numbers for your answers');
  });

