  import { $, $$, balanceAt, dayIn, fmtDate, html, join, loanSchedule, mIdx, raw, recurAmounts } from './core.js';
  import { APP, CHANGELOG, chip } from './info.js';
  import { HELP } from './help-texts.js';
  import { exact, runningFor, state } from './state.js';
  import { HOST } from './storage.js';
  import { TOURS, TOUR_GUIDES } from './tour.js';
  import { PAGE_TOUR_LIST } from './page-tours.js';
  import { reviewRangeNow } from './review.js';
  import { prefs } from './prefs.js';
  /* ---------- about and the calculation check ---------- */
  export function selfCheck() {
    const out = [];
    const add = (name, pass, detail) => out.push({ name, pass, detail });
    const c = state.c;
    let e1 = 0, e2 = 0, e3 = 0, e4 = 0;
    for (let i = 0; i < c.H; i++) {
      const prev = i === 0 ? c.openTotal : c.total[i - 1];
      e1 = Math.max(e1, Math.abs(c.total[i] - prev - (c.totalIn[i] - c.totalOut[i])));
      e2 = Math.max(e2, Math.abs(c.total[i] - c.current[i] - c.savings[i] - c.potTotal[i]));
      const run = runningFor(c, i), b = balanceAt(run, run.dim);
      e3 = Math.max(e3, Math.abs(b.total - c.total[i]));
      const sumIn = c.rows.filter(r => r.group === 'income' || r.group === 'extra').reduce((a, r) => a + r.values[i], 0);
      const sumOut = c.rows.filter(r => ['costs', 'loans', 'debts', 'spend'].includes(r.group)).reduce((a, r) => a + r.values[i], 0);
      e4 = Math.max(e4, Math.abs(sumIn - c.totalIn[i]), Math.abs(sumOut - c.totalOut[i]));
    }
    add('Each month, the new total equals the old total plus money in minus money out', e1 < 0.01, `largest gap ${exact(e1)}`);
    add('Current account, savings and budget pots add up to the total', e2 < 0.01, `largest gap ${exact(e2)}`);
    // 0.33: each account on its own adds up to the current account and savings
    let e6 = 0;
    for (let i = 0; i < c.H; i++) ['current', 'savings'].forEach(t => { const sum = (c.accts || []).filter(a => a.type === t).reduce((x, a) => x + c.acctBal[a.id][i], 0); e6 = Math.max(e6, Math.abs(sum - (t === 'current' ? c.current[i] : c.savings[i]))); });
    add('Your accounts add up to the current account and savings', e6 < 0.01, `largest gap ${exact(e6)}`);
    add('The day-by-day balance ends exactly on the month-end balance', e3 < 0.01, `largest gap ${exact(e3)}`);
    add('Item rows add up to the monthly totals', e4 < 0.01, `largest gap ${exact(e4)}`);
    let e5 = 0;
    state.items.filter(it => it.kind === 'loan' && it.mode !== 'until').forEach(it => { const s = loanSchedule(it, c.S, 1300, c.S); if (!s.never) e5 = Math.max(e5, Math.abs(s.pay.reduce((a, v) => a + v, 0) - s.startBal - s.totalInterest)); });
    add('For every loan, the payments add up to the balance plus interest', e5 < 0.01, `largest gap ${exact(e5)}`);
    // examples with answers worked out by formula, independent of the projection
    const S = mIdx('2030-01');
    const ann = loanSchedule({ mode: 'balance', balance: 10000, rate: 6, payment: 193.33, start: '2030-01' }, S, 120);
    add('Fixed-payment loan: 10,000 at 6% with 193.33 a month is paid off in 60 payments', ann.endMi - S + 1 === 60, `${ann.endMi - S + 1} payments`);
    const lin = loanSchedule({ mode: 'linear', balance: 12000, rate: 5, start: '2030-01', end: '2030-12' }, S, 24);
    const linInterest = 12000 * 0.05 / 12 * (12 + 1) / 2;
    add('Linear loan: total interest equals monthly rate × balance × (n + 1) / 2', Math.abs(lin.totalInterest - linInterest) < 0.01, `${exact(lin.totalInterest)} vs ${exact(linInterest)}`);
    const io = loanSchedule({ mode: 'interest', balance: 50000, rate: 3, start: '2030-01', end: '2031-12' }, S, 36);
    add('Interest-only loan: 125 a month, then the balance in the last month', Math.abs(io.pay[0] - 125) < 0.01 && Math.abs(io.pay[23] - 50125) < 0.01, `${exact(io.pay[0])} / ${exact(io.pay[23])}`);
    const gr = recurAmounts({ amount: 1000, every: 1, start: '2030-01', growth: 3, growthMonth: 7 }, S, 36);
    add('Yearly increase: 1,000 plus 3% each July gives 1,030, then 1,060.90', Math.abs(gr.vals[5] - 1000) < 0.001 && Math.abs(gr.vals[6] - 1030) < 0.001 && Math.abs(gr.vals[18] - 1060.9) < 0.001, `${exact(gr.vals[6])} / ${exact(gr.vals[18])}`);
    const wk = dayIn({ day: 24, weekend: 'before' }, mIdx('2026-10'));
    add('Weekend rule: Saturday 24 Oct 2026 moves to Friday the 23rd', wk === 23, `day ${wk}`);
    return out;
  }
  // the same points as src/pwa/privacy.html (the policy the app stores link to), in short
  const NOT_ADVICE = 'Money Timeline is a planning tool: it calculates with the numbers you enter. Nothing in it is financial, tax, legal or investment advice; for decisions about your money, talk to a qualified adviser.';
  const PRIVACY = [
    'No account, no ads, no analytics, no tracking. Your plan stays on your device, and nobody else can see it, including the author.',
    'Nothing leaves your device unless you do it yourself: downloading or sharing a backup, cloud backup to your own storage account (sent straight there, encrypted first when you set a password), or a bug report from your own email app.',
    'In the phone app, Android’s automatic backup is off and the app never checks for updates; the font and the demo plans are built in.',
    'If the author ever offers syncing through their own server, it will be optional and end-to-end encrypted: your plan is encrypted on your device with a key from a recovery phrase only you have, so the server only holds data nobody can read. No email or account needed.',
  ];
  // the About page is a set of separate cards: the check first, then the app, how the numbers work, what's new
  // "Show more" only under entries longer than 3 lines (measured while the page is visible)
  export function clampChangelog() {
    if ($('#view-about').hidden) return;
    $$('#aboutCard .cl-text').forEach(t => { if (!t.closest('dd').classList.contains('open')) t.nextElementSibling.hidden = t.scrollHeight <= t.clientHeight + 2; });
  }
  export function renderAbout(results) {
    const el = $('#aboutCard');
    const checks = results ? html`<div class="table-wrap" style="margin-top:12px"><table class="items"><tbody>${results.map(r => html`<tr><td>${r.pass ? chip('good', 'Pass') : chip('crit', 'Fail')}</td><td>${r.name}</td><td class="num muted">${r.detail}</td></tr>`)}</tbody></table></div><p class="dl-note">${results.every(r => r.pass) ? 'All checks passed on your current plan.' : 'Some checks failed. Please report this with a backup of your plan.'}</p>` : '';
    const show = state.showAllChangelog ? CHANGELOG.length : 3;
    requestAnimationFrame(clampChangelog);
    el.innerHTML = html`
      <article class="card about-check">
        <div class="card-head"><div><h2>Check the calculations</h2><p class="sub">Runs checks on your current plan and on examples with known answers, so you can see the numbers add up.</p></div><button class="btn primary" data-action="selfcheck">Run the check</button></div>
        ${checks}
      </article>
      <article class="card">
        <div class="card-head"><div><span class="eyebrow">About</span><h2>${APP.name}</h2><p class="sub">Version ${APP.version}, released ${fmtDate(APP.released)}</p></div><button class="btn small" data-action="tab" data-tab="overview">Back to the overview</button></div>
        <p style="max-width:65ch;margin:0 0 14px">A personal money planner that shows month by month what comes in, what goes out and what you\u2019ll have: income, regular costs, loans, debts, savings goals, budget pots and one-time items, with your agenda next to it. It runs entirely in your browser.</p>
        <dl class="about-dl">
          <dt>Author</dt><dd>${APP.author} \u00b7 <a href="mailto:${APP.email}">${APP.email}</a></dd>
          <dt>Found a bug?</dt><dd><button type="button" class="btn small" data-action="report-bug">Report a bug to the author</button> <button type="button" class="btn small ghost" data-action="feature-request">Request a feature</button></dd>
          <dt>Source code</dt><dd>${APP.repo ? html`<a href="${APP.repo}" target="_blank" rel="noopener">${APP.repo}</a>` : 'This file is the full source code: everything is in one HTML page.'}</dd>
          <dt>Your data</dt><dd>${HOST ? html`Your plan is saved by ${HOST.name || 'the app'}${HOST.about ? ': ' + HOST.about : ''}. It isn\u2019t sent anywhere else.` : raw('Nothing is sent anywhere. Your plan is saved inside this HTML file (and, until it is saved, kept in this browser). For other apps: the data is plain JSON in the last &lt;script&gt; block of the file, and a host app can take over loading and saving through <code>window.MoneyTimelineHost</code>.')}</dd>
          <dt>Not financial advice</dt><dd id="notAdvice">${NOT_ADVICE}</dd>
        </dl>
      </article>
      <article class="card" id="privacyCard">
        <div class="card-head"><div><h2>Privacy</h2><p class="sub">Money Timeline collects no data.</p></div>${HOST && HOST.phone ? html`<a class="btn small" href="privacy.html" target="_blank" rel="noopener">Full privacy policy</a>` : ''}</div>
        <ul class="privacy-list">${PRIVACY.map(p => html`<li>${p}</li>`)}</ul>
      </article>
      <article class="card tour-card">
        <div class="card-head"><div><h2>Tour and guides</h2><p class="sub">See where to start and what every part does, or follow a guide for one task.</p></div></div>
        <div class="ag-actions">${['data', 'overview', 'advanced'].map(k => html`<button class="btn small${k === 'data' ? ' primary' : ''}" data-action="tour" data-tour-id="${k}">${TOURS[k].title}</button>`)}</div>
        <p class="tour-guides"><span class="muted">Tours of each page:</span> ${join(PAGE_TOUR_LIST.filter(k => k !== 'review' && (k !== 'people' || prefs.featPeople)).map(k => html`<button type="button" class="linkbtn" data-action="tour" data-tour-id="${k}">${TOURS[k].title}</button>`), ' · ')}<span class="tour-rv"${reviewRangeNow() ? '' : raw(' hidden')}> · <button type="button" class="linkbtn" data-action="tour" data-tour-id="review">${TOURS.review.title}</button></span></p>
        <p class="tour-guides"><span class="muted">How do I…</span> ${join(TOUR_GUIDES.map(k => html`<button type="button" class="linkbtn" data-action="tour" data-tour-id="${k}">${TOURS[k].title}</button>`), ' · ')}</p>
      </article>
      <article class="card">
        <div class="card-head"><div><h2>What\u2019s new</h2></div></div>
        <dl translate="no" class="about-dl changelog${show < CHANGELOG.length ? raw(' faded" data-action="changelog-all" title="Click to read all versions') : ''}">${CHANGELOG.slice(0, show + (show < CHANGELOG.length ? 2 : 0)).map(([v, d, txt]) => html`<dt>${v} <span class="muted">${fmtDate(d)}</span></dt><dd><div class="cl-text">${txt}</div><button type="button" class="linkbtn cl-more" data-action="cl-more" hidden>Show more</button></dd>`)}</dl>
        <div class="ag-actions">${CHANGELOG.length > 3 ? html`<button class="btn small ghost" data-action="changelog-all">${state.showAllChangelog ? 'Show the latest only' : `Show all ${CHANGELOG.length} versions`}</button>` : ''}${APP.repo ? html`<a class="btn small ghost" id="allVersions" href="${APP.repo + '/blob/main/CHANGELOG.md'}" target="_blank" rel="noopener noreferrer">Every version on GitHub</a>` : ''}</div>
      </article>
      <article class="card">
        <div class="card-head"><div><h2>How the numbers work</h2><p class="sub">Every \u201c?\u201d in the app, in one place.</p></div></div>
        <label class="help-search"><span class="sr">Search the explanations</span><input type="search" id="helpSearch" placeholder="Search the explanations, e.g. buffer or interest" autocomplete="off"></label>
        <dl class="about-dl help-dl">${Object.keys(HELP).map(k => html`<dt data-k="${k}">${HELP[k][0]}</dt><dd data-k="${k}">${HELP[k][1]}</dd>`)}</dl>
        <p class="sr-empty" id="helpNone" hidden>No explanation matches that.</p>
      </article>
      <article class="card">
        <div class="card-head"><div><h2>License</h2></div></div>
        <p class="dl-note" style="margin:0">MIT License \u00b7 Copyright (c) 2026 ${APP.author}. Permission is hereby granted, free of charge, to any person obtaining a copy of this software, to deal in the software without restriction, subject to including this notice. The software is provided \u201cas is\u201d, without warranty of any kind. This app is a planning aid, not financial advice.</p>
      </article>`;
  }

