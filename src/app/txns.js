  import { $, $$, E, fmtDate, html, onAction, raw } from './core.js';
  import { catLabel, exact, fmtInputNum, money, parseAmount, state } from './state.js';
  import { persistLocal, updatePlan } from './storage.js';
  import { render } from './overview.js';
  import { acctOptions, acctValue, multiAccounts } from './accounts.js';
  import { cbxTrigger, closeCombo, rememberCategory, txAmountHtml } from './combobox.js';
  import { searchText } from './listsearch.js';
  import { applyRules, matchCategory, renderActuals, txnDetails, txnLabel } from './bank.js';
  import { toast } from './actions.js';
  import { prefs } from './prefs.js';
  /* ---------- bank transactions (0.38): notes, tags, splits, your account, To review, merchants and tags ---------- */
  // engine.js has the logic (normTxn, txnParts, tagTotals, merchants, ruleForPayee, reviewChoices); this part draws it.
  // A transaction's own fields (engine.js: normTxn): note, tags, splits [{ amount, cat, note }] and reviewed (false while
  // it waits in To review; transactions from before 0.38 have none, so they count as reviewed).
  const ICON_TICK = raw('<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- under a transaction's name: its tags, your note and how it is split ---------- */
  export function txnExtras(t) {
    const tags = Array.isArray(t.tags) ? t.tags : [];
    const parts = t.splits && t.splits.length ? E.txnParts(t) : [];
    return html`${tags.length ? html`<span class="tx-tags">${tags.map(g => html`<span class="tx-tag" translate="no">${g}</span>`)}</span>` : ''}${t.note ? html`<small class="tx-note" translate="no">${t.note}</small>` : ''}${parts.length ? html`<small class="tx-split-line"><span>Split:</span>${parts.map(p => html`<span class="tx-part">${p.cat ? catLabel(p.cat) : 'Not categorized'} <span class="tx-part-amt">${exact(Math.abs(p.amount))}</span></span>`)}</small>` : ''}`;
  }
  // a tag picked from a rule adds itself to the transactions that rule matches (import, and when you add the rule)
  export function applyRuleTags(t, rules) {
    const g = E.ruleTags(t, rules || state.rules);
    if (g.length) t.tags = E.normTags((t.tags || []).concat(g));
  }

  /* ---------- the transaction window: category, amount, your account, tags, note and split ---------- */
  const TXD = { id: null, tags: [] };
  export function openTxn(id) {
    const t = state.txns.find(x => x.id === id);
    if (!t) return;
    TXD.id = id; TXD.tags = (t.tags || []).slice();
    $('#txTitle').textContent = t.name || t.desc || 'Transaction';
    $('#txTitle').setAttribute('translate', t.name || t.desc ? 'no' : 'yes');   // the bank's words stay as they are
    $('#txInfo').innerHTML = html`<b>${fmtDate(t.date)}</b>${t.name && t.desc ? html` · <span translate="no">${t.desc}</span>` : ''}${txnDetails(t)}`;
    $('#txCatSlot').innerHTML = cbxTrigger('txCat', t.cat || '', 'Choose a category', raw(' data-cbx="txdlg"'));
    $('#txAmt').value = fmtInputNum(t.amount, 2);
    $('#txWas').textContent = t.origAmount != null && Math.abs(t.origAmount - t.amount) > 0.004 ? `Was ${exact(t.origAmount)} originally` : 'Change it if the bank amount isn’t what it really cost you, for example when a friend paid you back part of it.';
    // which of your accounts it belongs to: only asked when you have more than one
    const many = multiAccounts();
    $('#txAcctField').hidden = !many;
    $('#txAcct').innerHTML = many ? html`${acctOptions().map(([v, n]) => html`<option value="${v}"${v === acctValue(t.acct, null) ? ' selected' : ''}>${n}</option>`)}` : '';
    $('#txNote').value = t.note || '';
    $('#txNote').placeholder = MTI18n.t('Anything you want to remember about it');   // a textarea isn't translated by itself
    drawTxTags();
    drawSplit((t.splits || []).map(s => ({ amount: Math.abs(s.amount), cat: s.cat, note: s.note || '' })));
    const d = $('#txDlg');
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
  }
  // tags: chips you can remove, a box to type a new one (Enter or a comma adds it), and the ones you used before
  function drawTxTags(focus) {
    const used = E.tagsUsed(state.txns).filter(g => !TXD.tags.includes(g));
    $('#txTagBox').innerHTML = html`${TXD.tags.map((g, k) => html`<span class="tg-chip"><span translate="no">${g}</span><button type="button" class="tg-x" data-action="txd-tag-del" data-i="${k}" aria-label="Remove this tag" title="Remove this tag">×</button></span>`)}<input type="text" id="txTagIn" list="txTagList" maxlength="30" autocomplete="off" enterkeyhint="done" placeholder="${TXD.tags.length ? 'Add another' : 'Add a tag, such as vacation'}"${TXD.tags.length >= E.MAX_TAGS ? ' disabled' : ''}><datalist id="txTagList">${used.map(g => html`<option value="${g}"></option>`)}</datalist>`;
    const sugg = used.slice(0, 6);
    $('#txTagSugg').innerHTML = sugg.length ? html`<span class="muted">Used before:</span>${sugg.map(g => html`<button type="button" class="tg-add" data-action="txd-tag-add" data-tag="${g}"><span aria-hidden="true">+</span> <span translate="no">${g}</span></button>`)}` : '';
    if (focus) $('#txTagIn').focus();
  }
  function addTxTag(v) {
    const add = E.normTags(String(v || '').split(',')).filter(g => !TXD.tags.includes(g));
    if (!add.length) return false;
    TXD.tags = E.normTags(TXD.tags.concat(add));
    return true;
  }
  onAction('txd-tag-add', b => { addTxTag(b.dataset.tag); drawTxTags(true); });
  onAction('txd-tag-del', b => { TXD.tags.splice(+b.dataset.i, 1); drawTxTags(true); });
  document.addEventListener('keydown', ev => {
    const el = ev.target;
    if (!el || el.id !== 'txTagIn') return;
    if (ev.key === 'Enter' || ev.key === ',') {
      ev.preventDefault();   // not the window's Save
      if (addTxTag(el.value)) drawTxTags(true); else el.value = '';
    } else if (ev.key === 'Backspace' && !el.value && TXD.tags.length) { TXD.tags.pop(); drawTxTags(true); }
  });
  // a tag picked from the suggestions list of the box goes in straight away
  document.addEventListener('input', ev => {
    const el = ev.target;
    if (el && el.id === 'txTagIn' && ev.inputType === 'insertReplacementText' && addTxTag(el.value)) drawTxTags(true);
    if (el && (el.id === 'txAmt' || el.closest('#txSplit'))) splitRest();
  });

  // split over categories: each part an amount (always positive here) and a category; the rest keeps the main category
  function drawSplit(parts) {
    const box = $('#txSplit');
    if (!parts.length) {
      box.innerHTML = html`<div class="sp-start"><button type="button" class="btn small" data-action="txd-split-add">Split over categories</button><small>For a receipt with different things on it, such as groceries and household things.</small></div>`;
      return;
    }
    box.innerHTML = html`<span class="sp-head">Split over categories</span>
      <div class="sp-rows">${parts.map((p, k) => html`<div class="sp-row">
        <input type="text" class="sp-amt" inputmode="decimal" data-fmt="money" data-dec="2" value="${p.amount ? fmtInputNum(p.amount, 2) : ''}" placeholder="Amount" aria-label="Amount of this part" autocomplete="off">
        ${cbxTrigger('', p.cat || '', 'Category', raw(' data-cbx="split" aria-label="Category of this part"'))}
        <input type="text" class="sp-note" value="${p.note || ''}" maxlength="120" placeholder="Note (optional)" aria-label="Note on this part" autocomplete="off">
        <button type="button" class="icon-btn sp-x" data-action="txd-split-del" data-k="${k}" aria-label="Remove this part" title="Remove this part">×</button></div>`)}</div>
      <div class="sp-foot"><button type="button" class="btn small ghost" data-action="txd-split-add">Add a part</button><small class="sp-rest" id="txSplitRest" aria-live="polite"></small></div>`;
    splitRest();
  }
  const readSplitParts = () => $$('#txSplit .sp-row').map(r => ({ amount: Math.round(Math.abs(parseAmount(r.querySelector('.sp-amt').value) || 0) * 100) / 100, cat: r.querySelector('.cbx-trigger').value, note: r.querySelector('.sp-note').value.trim() }));
  // what is left for the main category, as you type
  export function splitRest() {
    const el = $('#txSplitRest');
    if (!el) return;
    const amt = Math.abs(parseAmount($('#txAmt').value) || 0), sum = readSplitParts().reduce((a, p) => a + p.amount, 0), rest = Math.round((amt - sum) * 100) / 100;
    const main = $('#txCat') ? $('#txCat').value : '';
    el.classList.toggle('warn', rest < -0.004);
    el.textContent = rest < -0.004 ? `The parts are ${exact(-rest)} more than the amount` : `${exact(rest)} stays in ${main || 'Not categorized'}`;
  }
  onAction('txd-split-add', () => {
    const parts = readSplitParts().concat([{ amount: 0, cat: '', note: '' }]);
    drawSplit(parts);
    const rows = $$('#txSplit .sp-amt');
    rows[rows.length - 1].focus();
  });
  onAction('txd-split-del', b => { const parts = readSplitParts(); parts.splice(+b.dataset.k, 1); drawSplit(parts); });

  $('#txCancel').addEventListener('click', () => { closeCombo(); $('#txDlg').close(); });
  $('#txForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const t = state.txns.find(x => x.id === TXD.id);
    if (!t) return;
    const amt = Math.round(parseAmount($('#txAmt').value) * 100) / 100;
    if (!Number.isFinite(amt) || amt === 0) { toast('Enter an amount (use − for money out).'); return; }
    // the parts of a split: rows left empty don't count
    const parts = readSplitParts().filter(p => p.amount || p.cat || p.note);
    const problem = E.splitProblem(amt, parts);
    if (problem) { toast(problem === 'amount' ? 'Give every part an amount, or remove it.' : problem === 'category' ? 'Pick a category for every part.' : 'The parts add up to more than the amount.'); return; }
    // keep the bank's own amount the first time it changes; changing it back removes the note
    if (Math.abs(amt - t.amount) > 0.004) { if (t.origAmount == null) t.origAmount = t.amount; t.amount = amt; }
    if (t.origAmount != null && Math.abs(t.origAmount - t.amount) <= 0.004) delete t.origAmount;
    const cat = $('#txCat').value;
    if (cat !== (t.cat || '')) { t.cat = cat; t.manual = !!cat; rememberCategory(cat); }
    const splits = E.normSplits(parts, t.amount);
    if (splits.length) t.splits = splits; else delete t.splits;
    addTxTag($('#txTagIn').value);   // a tag typed but not added yet
    if (TXD.tags.length) t.tags = E.normTags(TXD.tags); else delete t.tags;
    const note = $('#txNote').value.trim().slice(0, 300);
    if (note) t.note = note; else delete t.note;
    if (multiAccounts()) { const a = $('#txAcct').value; if (a && a !== acctValue(t.acct, null)) t.acct = a; }
    if (E.needsReview(t)) t.reviewed = true;   // you looked at it
    closeCombo();
    $('#txDlg').close();
    renderActuals(state.c);
    persistLocal();
  });

  /* ---------- To review: transactions you imported and haven't looked at yet ---------- */
  export const toReview = () => state.txns.filter(E.needsReview);
  // the number on the Bank page's button in the menu (and a dot on More on a phone)
  export function renderReviewBadge() {
    const n = toReview().length, tab = $('#tab-actuals');
    if (!tab) return;
    let b = tab.querySelector('.tab-badge');
    if (!n) { if (b) b.remove(); }
    else {
      if (!b) { b = document.createElement('span'); b.className = 'tab-badge'; tab.appendChild(b); }
      b.innerHTML = html`<span aria-hidden="true">${n > 99 ? '99+' : String(n)}</span><span class="sr">${n} to review</span>`;
    }
    const more = $('#tabMore');
    if (more) more.classList.toggle('has-review', n > 0);
  }
  const TXR_SHOW = 6;
  export function reviewBoxHtml() {
    const list = toReview();
    if (!list.length) return '';
    // the ones without a category first, then the newest
    list.sort((a, b) => (a.cat ? 1 : 0) - (b.cat ? 1 : 0) || b.date.localeCompare(a.date));
    const shown = state.reviewAll ? list : list.slice(0, TXR_SHOW);
    const row = t => {
      const choices = E.reviewChoices(t, state.txns, prefs.recentCats, 3);
      return html`<li class="txr-row" data-id="${t.id}">
        <div class="txr-main" data-action="txn-edit" data-id="${t.id}" title="Click to edit"><span class="txr-date">${fmtDate(t.date)}</span><span class="txr-name">${txnLabel(t)}</span></div>
        <span class="txr-amt">${txAmountHtml(t)}</span>
        <div class="txr-cats" role="group" aria-label="Pick a category">${choices.map(c => html`<button type="button" class="txr-cat${c === t.cat ? ' on' : ''}" data-action="txr-cat" data-id="${t.id}" data-cat="${c}" aria-pressed="${c === t.cat}">${catLabel(c)}</button>`)}${cbxTrigger('', '', 'Other…', html` data-cbx="review" data-id="${t.id}" aria-label="Another category"`)}</div>
        <button type="button" class="btn small ghost txr-ok" data-action="txr-done" data-id="${t.id}" title="${t.cat ? 'Keep this category' : 'Leave it without a category'}">${ICON_TICK}<span class="txr-ok-l">Reviewed</span></button>
      </li>`;
    };
    const more = list.length > TXR_SHOW ? html`<button type="button" class="btn small ghost" data-action="txr-more">${state.reviewAll ? 'Show fewer' : `Show all ${list.length} to review`}</button>` : '';
    return html`<section class="txr-box" id="txReview" aria-labelledby="txrTitle">
      <div class="txr-head"><div><h3 id="txrTitle">To review <span class="txr-count">${list.length}</span></h3><p class="sub">New from your imports. Pick the right category, or mark it as reviewed when the category is right.</p></div>
        <button type="button" class="btn small" data-action="txr-all">${ICON_TICK}Mark all reviewed</button></div>
      <ul class="txr-list">${shown.map(row)}</ul>${more}</section>`;
  }
  // done with these: out of the list, softly
  function markReviewed(ts) {
    const apply = () => { ts.forEach(t => { t.reviewed = true; }); renderActuals(state.c); persistLocal(); };
    const rows = ts.map(t => document.querySelector(`.txr-row[data-id="${CSS.escape(t.id)}"]`)).filter(Boolean);
    if (!rows.length || reducedMotion()) { apply(); return; }
    rows.forEach(r => r.classList.add('txr-gone'));
    setTimeout(apply, 170);
  }
  export function reviewWithCategory(t, c) {
    if (!t) return;
    if (c !== (t.cat || '')) { t.cat = c; t.manual = !!c; }
    rememberCategory(c);
    markReviewed([t]);
  }
  onAction('txr-cat', b => reviewWithCategory(state.txns.find(x => x.id === b.dataset.id), b.dataset.cat));
  onAction('txr-done', b => { const t = state.txns.find(x => x.id === b.dataset.id); if (t) markReviewed([t]); });
  onAction('txr-all', () => { const list = toReview(); if (!list.length) return; markReviewed(list); toast(list.length === 1 ? 'Marked 1 transaction as reviewed.' : `Marked ${list.length} transactions as reviewed.`); });
  onAction('txr-more', () => { state.reviewAll = !state.reviewAll; renderActuals(state.c); });

  /* ---------- merchants: everyone you paid or who paid you, with a rule in one go ---------- */
  const MC_SHOW = 25;
  export function merchantsHtml(txns) {
    const list = E.merchants(txns, state.rules);
    if (!list.length) return raw('<p class="muted">No transactions with a name yet.</p>');
    const searching = !!searchText('bank-merch').trim();
    const shown = state.merchAll || searching ? list : list.slice(0, MC_SHOW);
    const byId = new Map(txns.map(t => [t.id, t]));
    const row = m => {
      const open = state.merchOpen === m.key;
      const head = html`<tr class="pay-row${open ? ' open' : ''}" data-action="merch-open" data-key="${m.key}" aria-expanded="${open}" tabindex="0"><td><b translate="no">${m.name}</b><small class="pay-cat-sm">${m.cat ? catLabel(m.cat) : 'Not categorized'}</small></td><td>${m.cat ? catLabel(m.cat) : raw('<span class="tag tl-open">No category</span>')}</td><td class="num">${m.count}</td><td class="num"><span class="${m.total < 0 ? 'neg' : 'pos'}">${exact(m.total)}</span></td><td class="num">${exact(m.avg)}</td><td class="nowrap">${fmtDate(m.last)}</td></tr>`;
      if (!open) return head;
      const ts = m.ids.map(id => byId.get(id)).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
      const r = E.ruleForPayee(ts), cat = m.cat && m.cat !== 'Income' ? m.cat : '';
      return html`${head}<tr class="pay-detail"><td colspan="6"><div class="pay-in">
        <ul class="pay-txns">${ts.slice(0, 8).map(t => html`<li class="tx-row" data-action="txn-edit" data-id="${t.id}" title="Click to edit"><span class="nowrap">${fmtDate(t.date)}</span><span class="pay-tcat">${t.cat ? catLabel(t.cat) : 'Not categorized'}</span><span class="num">${txAmountHtml(t)}</span></li>`)}</ul>
        ${ts.length > 8 ? html`<small class="muted">${`And ${ts.length - 8} more`}</small>` : ''}
        <div class="pay-rule"><b>Make a rule from it</b>
          <label class="field" for="payWord"><span>Contains</span><input type="text" id="payWord" value="${r.word}" data-field="${r.field}" autocomplete="off" translate="no"></label>
          <label class="field" for="payCat"><span>Put it in</span>${cbxTrigger('payCat', cat, 'Choose a category', raw(' data-cbx="rule"'))}</label>
          <button type="button" class="btn primary" data-action="merch-rule" data-key="${m.key}">Make a rule</button>
        </div></div></td></tr>`;
    };
    const more = !searching && list.length > MC_SHOW ? html`<div class="tx-more"><button class="btn small ghost" data-action="merch-all">${state.merchAll ? 'Show fewer' : `Show all ${list.length} names`}</button></div>` : '';
    return html`<div class="table-wrap"><table class="items pay-table"><thead><tr><th>Name</th><th>Category</th><th class="num">Times</th><th class="num">Total</th><th class="num">Average</th><th>Last</th></tr></thead><tbody>${shown.map(row)}</tbody></table></div>${more}`;
  }
  onAction('merch-open', b => { state.merchOpen = state.merchOpen === b.dataset.key ? '' : b.dataset.key; renderActuals(state.c); });
  onAction('merch-all', () => { state.merchAll = !state.merchAll; renderActuals(state.c); });
  onAction('merch-rule', () => {
    const w = $('#payWord'), word = w.value.trim().slice(0, 60), cat = matchCategory($('#payCat').value);
    if (!word) { toast('Type a word to look for.'); return; }
    if (!cat) { toast('Pick a category from the list.'); return; }
    const r = { word, field: w.dataset.field === 'name' ? 'name' : 'any', cat };
    // first in the list: a rule for one name is more precise than the ones you had
    updatePlan({ rules: [r].concat(state.rules) });
    state.txns.forEach(applyRules);
    state.merchOpen = '';
    render(); persistLocal();
    toast(`Rule added: ${E.describeRule(r)}`);
  });
  // a row of the table opens with Enter or Space too
  document.addEventListener('keydown', ev => {
    const r = ev.target && ev.target.closest && ev.target.closest('tr.pay-row');
    if (r && ev.target === r && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); r.click(); }
  });

  /* ---------- tags: what each one cost ---------- */
  export function tagsPaneHtml(txns) {
    const list = E.tagTotals(txns, state.rules);
    if (!list.length) return raw('<p class="muted tg-empty">No tags yet. Open a transaction and add a tag, such as “vacation” or “work expense”, to see what each one cost here.</p>');
    const when = x => x.first === x.last ? fmtDate(x.first) : `${fmtDate(x.first)} – ${fmtDate(x.last)}`;
    return html`<div class="table-wrap"><table class="items tg-table"><thead><tr><th>Tag</th><th class="num">Transactions</th><th class="num">Spent</th><th class="num">Money in</th><th>When</th></tr></thead>
      <tbody>${list.map(x => html`<tr class="tx-row" data-action="tag-filter" data-tag="${x.tag}" title="Show these transactions"><td><span class="tx-tag" translate="no">${x.tag}</span></td><td class="num">${x.count}</td><td class="num">${money(x.spent)}</td><td class="num">${x.inn ? money(x.inn) : '—'}</td><td class="nowrap">${when(x)}</td></tr>`)}</tbody></table></div>
      <p class="dl-note">Spent is money out minus refunds; transfers between your accounts don’t count.</p>`;
  }
  onAction('tag-filter', b => { state.txTag = b.dataset.tag; state.txPane = 'list'; renderActuals(state.c); });
  onAction('tag-clear', () => { state.txTag = ''; renderActuals(state.c); });
