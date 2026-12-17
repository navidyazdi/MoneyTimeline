  import { $, DATE_LOCALE, DEFAULT_CATS, E, fmtDate, html, mIdx, mLong, onAction, raw } from './core.js';
  import { chip } from './info.js';
  import { catLabel, exact, money, settings, signed, state } from './state.js';
  import { accounts, acctName, acctOptions, acctValue, multiAccounts } from './accounts.js';
  import { cbxTrigger, setCbx, txAmountHtml } from './combobox.js';
  import { applyListSearch, searchBox, searchText } from './listsearch.js';
  import { merchantsHtml, renderReviewBadge, reviewBoxHtml, tagsPaneHtml, txnExtras } from './txns.js';
  import { aiBtn } from './vault-ui.js';
  /* ---------- bank transactions (CSV) ---------- */
  const IGNORE = 'Ignore (transfer)';
  // reading bank exports lives in engine.js (parseCsv, prepareBankRows, guessMapping, csvRowsToTxns)
  export const { parseCsv, DATE_FORMATS, guessMapping, csvRowsToTxns } = E;
  export function applyRules(t) { t.cat = E.categorize(t, state.rules); }   // see engine.js
  // transactions on a timeline: one stop per day, newest first, with what went in and out that day
  function txTimeline(list, full) {
    const days = new Map();
    list.forEach((t, k) => { if (!days.has(t.date)) days.set(t.date, []); days.get(t.date).push(Object.assign({ k }, t)); });
    const wd = new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'short' });
    return html`<ol class="tx-line">${Array.from(days.entries()).map(([iso, ts]) => {
      const net = ts.reduce((a, t) => a + t.amount, 0), d = new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
      const faded = ts[0].k >= full ? html` style="opacity:${ts[0].k >= full + 2 ? .2 : .5}"` : '';
      return html`<li class="tl-day"${faded}><div class="tl-date"><b translate="no">${wd.format(d)} ${d.getDate()}</b><span class="${net < 0 ? 'neg' : 'pos'}">${signed(net)}</span></div><ul>${ts.map(t => html`<li class="tl-tx ${t.amount < 0 ? 'out' : 'in'}" data-action="txn-edit" data-id="${t.id}" title="Click to edit"><i class="tl-dot" aria-hidden="true"></i><span class="tl-main">${txnLabel(t)}${t.cat ? html`<span class="tag">${catLabel(t.cat)}</span>` : raw('<span class="tag tl-open">No category</span>')}${txnExtras(t)}</span><span class="tl-amt">${txAmountHtml(t)}</span></li>`)}</ul></li>`;
    })}</ol>`;
  }
  // everything else the bank sent with a transaction, folded away
  export function txnDetails(t) {
    const rows = [['Your account', multiAccounts() && t.acct ? acctName(t.acct) : ''], ['Their account', t.account], ['Type', t.type]].concat(Object.entries(t.extra || {})).filter(([, v]) => v);
    if (!rows.length) return html``;
    return html`<details class="tx-info"><summary>More</summary><dl>${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl></details>`;
  }
  // the merchant in bold, the description under it
  export const txnLabel = t => t.name ? html`<b translate="no">${t.name}</b>${t.desc ? html`<small class="tx-desc" translate="no">${t.desc}</small>` : ''}` : html`<span translate="no">${t.desc || ''}</span>`;
  // every spending category you can pick: used ones, defaults and your own, minus the ones you hid
  export function allCategories() {
    const cs = settings().categories, hidden = new Set(cs.hidden);
    const used = E.categoriesOf(state.items);
    const set = new Set(Array.from(used.keys()).concat(cs.added, Object.keys(cs.budgets), DEFAULT_CATS.filter(k => !hidden.has(k))));
    return Array.from(set).filter(k => !E.SYSTEM_CATS.includes(k)).sort((a, b) => a.localeCompare(b));
  }
  // what you typed in a category box: '' for none, the category as spelled in the list, or null if there is none like it
  export function matchCategory(v) {
    const s = String(v || '').trim().toLowerCase();
    if (!s) return '';
    return categoryOptions().find(o => o.toLowerCase() === s) || null;
  }
  export function categoryOptions() {
    const set = new Set(allCategories());
    if (state.items.some(it => it.kind === 'loan' || it.kind === 'debt')) set.add('Loans & debts');
    return ['Income'].concat(Array.from(set).sort((a, b) => a.localeCompare(b))).concat([IGNORE]);
  }
  export function renderCsvMap() {
    const box = $('#csvMap'), s = state.csv;
    if (!s) { box.innerHTML = ''; return; }
    const head = s.rows[0];
    const colSel = (id, label, val, optional) => html`<label class="field" for="${id}"><span>${label}</span><select id="${id}" data-csv="1">${optional ? raw('<option value="-1">(none)</option>') : ''}${head.map((h, k) => html`<option value="${k}"${k === val ? ' selected' : ''}>${h || 'Column ' + (k + 1)}</option>`)}</select></label>`;
    const preview = csvRowsToTxns(s.rows.slice(0, 7), s.map);
    box.innerHTML = html`<div class="prefs" style="margin-bottom:12px">
      <div class="field wide"><span>Check the columns of ${s.name} (${s.rows.length - 1} rows)</span>${s.map.bank ? html`<small class="pos">Recognized as an export from ${(E.BANKS.find(b => b.id === s.map.bank) || {}).name || s.map.bank}: the columns below are set for you.</small>` : raw('<small>Bank not recognized: check which column holds what.</small>')}</div>
      <label class="field" for="csvBank"><span>Bank</span><select id="csvBank"><option value="">Other: I\u2019ll choose the columns</option>${E.BANKS.map(b => html`<option value="${b.id}"${b.id === s.map.bank ? ' selected' : ''}>${b.name}</option>`)}</select></label>
      ${colSel('csvDate', 'Date', s.map.date)}${colSel('csvAmount', 'Amount', s.map.amount)}${colSel('csvName', 'Merchant or name (optional)', s.map.name, true)}${colSel('csvDesc', 'Description (optional)', s.map.desc, true)}${colSel('csvAccount', 'Their account number (optional)', s.map.account, true)}${colSel('csvType', 'Transaction type (optional)', s.map.type, true)}${colSel('csvSign', 'Debit/credit column (optional)', s.map.sign, true)}
      ${multiAccounts() ? html`<label class="field" for="csvMine"><span>Your account</span><select id="csvMine">${acctOptions().map(([v, t]) => html`<option value="${v}"${v === (s.mine || acctValue('', 'current')) ? ' selected' : ''} translate="no">${t}</option>`)}</select><small>The account this file comes from</small></label>` : ''}
      <label class="field" for="csvFmt"><span>Date format</span><select id="csvFmt" data-csv="1">${Object.keys(DATE_FORMATS).map(f => html`<option${f === s.map.fmt ? ' selected' : ''}>${f}</option>`)}</select></label>
      <div class="field wide"><span>Preview</span>${preview.length ? html`<div class="table-wrap"><table class="items"><tbody>${preview.map(t => html`<tr><td class="nowrap">${fmtDate(t.date)}</td><td>${txnLabel(t)}</td><td class="num">${exact(t.amount)}</td></tr>`)}</tbody></table></div>` : raw('<small class="muted">No rows could be read with these settings. Check the date and amount columns.</small>')}</div>
      <div class="ag-actions"><button class="btn primary" data-action="csv-import">Import transactions</button><button class="btn ghost" data-action="csv-cancel">Cancel</button></div>
    </div>`;
  }
  // what you were typing in the rule form survives a redraw (found in a review, 2026-11-05: every change wiped it)
  const RULE_INPUTS = ['ruleField', 'ruleWord', 'ruleDir', 'ruleMin', 'ruleMax', 'ruleTag'];
  function keepRuleForm() {
    const vals = {};
    RULE_INPUTS.forEach(id => { const el = document.getElementById(id); if (el) vals[id] = el.value; });
    const cat = document.getElementById('ruleCat'), active = document.activeElement;
    return { vals, cat: cat ? cat.value : '', focus: active && RULE_INPUTS.includes(active.id) ? active.id : '', sel: active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null };
  }
  function restoreRuleForm(k) {
    Object.keys(k.vals).forEach(id => { const el = document.getElementById(id); if (el) el.value = k.vals[id]; });
    const cat = document.getElementById('ruleCat');
    if (cat && k.cat) setCbx(cat, k.cat);
    if (k.focus) { const el = document.getElementById(k.focus); if (el) { el.focus({ preventScroll: true }); if (k.sel) try { el.setSelectionRange(k.sel[0], k.sel[1]); } catch (e) { /* not a text field */ } } }
  }
  export function renderActuals(c) {
    renderCsvMap();
    renderReviewBadge();
    const el = $('#actualsBody');
    const kept = keepRuleForm();
    if (!state.txns.length) { el.innerHTML = raw('<div class="chart-empty">No bank transactions yet. Export them from your online banking as CSV and import the file here.</div>'); return; }
    const months = Array.from(new Set(state.txns.map(t => t.date.slice(0, 7)))).sort().reverse();
    if (!months.includes(state.actMonth)) state.actMonth = months[0];
    const ym = state.actMonth, mi = mIdx(ym), i = mi - c.S;
    // with several accounts (0.33): only the transactions of one account; those without one are the main current account's
    const many = multiAccounts();
    if (!many || !accounts().some(a => a.id === state.actAcct)) state.actAcct = '';
    const txns = state.txns.filter(t => t.date.startsWith(ym) && (!state.actAcct || acctValue(t.acct, null) === state.actAcct)).sort((a, b) => a.date.localeCompare(b.date));
    // spending per category as everywhere (engine.js bankTotals): a split transaction counts in each part's category
    const bt = E.bankTotals(txns, state.rules), actual = bt.byCat, actIn = bt.inn;
    // a month before your plan starts (a check-in moved the start on, or older bank history): your items as they are
    // now, run for that month (engine reviewPlan, as Month in review does); after the plan's end there is no plan
    const early = i < 0 ? E.reviewPlan(settings(), state.items, mi, c) : null;
    const pc = early ? early.c : c, pi = early ? early.i : i;
    const inPlan = pi >= 0 && pi < pc.H;
    const planned = inPlan ? pc.catsByMonth[pi] : new Map();
    const planIn = inPlan ? pc.totalIn[pi] : null;
    const budgets = settings().categories.budgets;
    const cats = Array.from(new Set(Array.from(planned.keys()).concat(Array.from(actual.keys()), Object.keys(budgets)))).sort((a, b) => (actual.get(b) || 0) - (actual.get(a) || 0));
    let tp = 0, ta = 0, tb = 0;
    const budgetCell = (k, av) => { const b = budgets[k]; if (!b) return raw('<td class="num muted">—</td>'); tb += b; return html`<td class="num">${money(b)}${av > b + 0.5 ? html`<span class="note warn">${money(av - b)} over</span>` : ''}</td>`; };
    const rowsHtml = cats.map(k => { const pv = planned.get(k) || 0, av = actual.get(k) || 0; tp += pv; ta += av; const d = av - pv; return html`<tr><td>${catLabel(k)}</td><td class="num">${money(pv)}</td>${budgetCell(k, av)}<td class="num">${money(av)}</td><td class="num"><span class="${Math.abs(d) < 0.5 ? '' : d > 0 ? 'neg' : 'pos'}">${signed(d)}</span></td></tr>`; });
    const uncategorized = bt.uncategorized;
    // all months (of the account you look at): for merchants, tags and a tag you filter on
    const acctTxns = state.txns.filter(t => !state.actAcct || acctValue(t.acct, null) === state.actAcct);
    const tags = E.tagsUsed(acctTxns);
    if (state.txTag && !tags.includes(state.txTag)) state.txTag = '';
    const pane = ['list', 'merchants', 'tags'].includes(state.txPane) ? state.txPane : 'list', tagF = state.txTag;
    const opts = categoryOptions();
    // newest first; the first 10 in full, a few more fading out, the rest behind "Show all"
    const TX_SHOW = 10, TX_FADE = 3;
    // only one category's transactions, when you came from a budget (budgets.js); or one tag (Tags)
    const onlyCat = state.actCat || '';
    const byTag = tagF ? acctTxns.filter(t => (t.tags || []).includes(tagF)) : txns;
    const listed = onlyCat ? byTag.filter(t => E.txnSpend(t, state.rules).some(p => p.cat === onlyCat)) : byTag;
    const newest = listed.slice().sort((a, b) => b.date.localeCompare(a.date));
    const searching = !!searchText('bank-txns').trim();
    const shown = state.showAllTxns || searching ? newest : newest.slice(0, TX_SHOW + TX_FADE);
    const txnRows = shown.map(t => html`<tr class="tx-row" data-action="txn-edit" data-id="${t.id}" title="Click to edit"><td class="nowrap">${fmtDate(t.date)}</td><td>${txnLabel(t)}${txnExtras(t)}${txnDetails(t)}</td><td class="num">${txAmountHtml(t)}</td><td>${cbxTrigger('', t.cat || '', 'Choose a category', html` data-cbx="txn" data-id="${t.id}" aria-label="Category of ${t.name || t.desc}"`)}</td></tr>`);
    const moreTx = searching ? '' : newest.length > TX_SHOW && !state.showAllTxns ? html`<div class="tx-more"><button class="btn small" data-action="txns-all">${tagF ? `Show all ${newest.length} transactions` : html`Show all ${newest.length} transactions of ${mLong(mi)}`}</button></div>` : state.showAllTxns && newest.length > TX_SHOW ? raw('<div class="tx-more"><button class="btn small ghost" data-action="txns-all">Show the last 10 only</button></div>') : '';
    const tagSum = tagF ? E.tagTotals(newest, state.rules).find(x => x.tag === tagF) : null;
    const onlyChip = onlyCat ? html`<span class="sort-chip bank-only"><button type="button" disabled>Only ${onlyCat}</button><button type="button" class="sc-x" data-action="bank-cat-clear" aria-label="Show all categories">×</button></span>` : '';
    const listHtml = html`${onlyChip}${tagF ? html`<div class="tg-filter"><span class="tx-tag" translate="no">${tagF}</span><span>${newest.length} transactions, ${money(tagSum ? tagSum.spent : 0)} spent</span><button type="button" class="btn small ghost" data-action="tag-clear">Show all transactions</button></div>` : ''}
      ${(state.txView || 'timeline') === 'timeline' ? txTimeline(shown, state.showAllTxns || searching ? Infinity : TX_SHOW) : html`<div class="table-wrap tx-wrap${!state.showAllTxns && !searching && shown.length > TX_SHOW ? ' faded' : ''}"><table class="items"><thead><tr><th>Date</th><th>Merchant and description</th><th class="num">Amount</th><th>Category</th></tr></thead><tbody>${txnRows}</tbody></table></div>`}
      ${moreTx}`;
    const panes = [['list', 'Transactions'], ['merchants', 'Merchants'], ['tags', 'Tags']];
    const tools = pane === 'list' ? html`${searchBox('bank-txns', newest.length, 'Search this list…', '#actualsBody .tl-tx, #actualsBody tr.tx-row', true)}${tags.length ? html`<label class="toggle-row" for="txTag"><span class="sr">Tag</span><select id="txTag" class="ctl-select"><option value="">All tags</option>${tags.map(g => html`<option value="${g}"${g === tagF ? ' selected' : ''} translate="no">${g}</option>`)}</select></label>` : ''}<div class="seg" role="radiogroup" aria-label="How to show transactions">${[['list', 'List'], ['timeline', 'Timeline']].map(([k, t]) => html`<label><input type="radio" name="txView" value="${k}"${(state.txView || 'timeline') === k ? ' checked' : ''}><span>${t}</span></label>`)}</div>`
      : pane === 'merchants' ? searchBox('bank-merch', E.merchants(acctTxns, state.rules).length, 'Search this list…', '#actualsBody tr.pay-row', true) : '';
    el.innerHTML = html`
      ${reviewBoxHtml()}
      <div class="ledger-tools" style="margin-bottom:12px">
        <label class="toggle-row" for="actMonth">Month <select id="actMonth" class="ctl-select">${months.map(m => html`<option value="${m}"${m === ym ? ' selected' : ''} translate="no">${mLong(mIdx(m))}</option>`)}</select></label>
        ${many ? html`<label class="toggle-row" for="actAcct">Account <select id="actAcct" class="ctl-select"><option value="">All accounts</option>${acctOptions().map(([v, t]) => html`<option value="${v}"${v === state.actAcct ? ' selected' : ''} translate="no">${t}</option>`)}</select></label>` : ''}
        ${uncategorized ? chip('warn', `${uncategorized} not categorized`) : chip('good', 'All categorized')}
        ${early ? raw('<span class="muted act-early">This month is before your plan starts: it is compared with your items as they are now.</span>') : inPlan ? '' : raw('<span class="muted">This month is outside your plan, so there’s nothing planned to compare with.</span>')}
      </div>
      <div class="table-wrap"><table class="items"><thead><tr><th>Spending</th><th class="num">Planned</th><th class="num">Budget</th><th class="num">Actual</th><th class="num">Difference with plan</th></tr></thead><tbody>${rowsHtml.length ? rowsHtml : raw('<tr class="empty-row"><td colspan="5">No spending this month.</td></tr>')}</tbody>
        <tfoot><tr><td class="lbl">Total spending</td><td class="num">${money(tp)}</td><td class="num">${tb ? money(tb) : '—'}</td><td class="num">${money(ta)}</td><td class="num"><span class="${ta - tp > 0.5 ? 'neg' : 'pos'}">${signed(ta - tp)}</span></td></tr>
        <tr><td class="lbl">Income</td><td class="num">${planIn == null ? '—' : money(planIn)}</td><td></td><td class="num">${money(actIn)}</td><td class="num">${planIn == null ? '—' : html`<span class="${actIn - planIn < -0.5 ? 'neg' : 'pos'}">${signed(actIn - planIn)}</span>`}</td></tr></tfoot></table></div>
      <p class="dl-note">Planned spending includes regular costs, budget pots, one-time items and loan payments for this month. Set a category per transaction below, or add a rule so it happens automatically.</p>
      <datalist id="txCats">${opts.map(o => html`<option value="${o}"></option>`)}</datalist>
      <details class="rules-box" id="rulesBox"${state.rulesOpen ? ' open' : ''}>
        <summary><b>Automatic categories (rules)</b><span>${state.rules.length ? `${state.rules.length} ${state.rules.length === 1 ? 'rule' : 'rules'}: a transaction that matches gets that category` : 'No rules yet: open this to sort transactions automatically by merchant, description or amount'}</span></summary>
        <div class="prefs rule-form">
          <div class="field wide">${searchBox('bank-rules', state.rules.length, 'Search this list…', '#rulesBox .legend .sort-chip')}${state.rules.length ? html`<div class="legend">${state.rules.map((r, k) => html`<span class="sort-chip"><button type="button" disabled>${E.describeRule(r)}${r.tag ? html`<span class="tx-tag" translate="no">${r.tag}</span>` : ''}</button><button type="button" class="sc-x" data-action="rule-del" data-i="${k}" aria-label="Remove rule">×</button></span>`)}</div>` : raw('<small>For example: “albert heijn” in merchant, money out, up to 100 → Groceries. Rules are checked from first to last; the first that matches wins. Fill in what matters and leave the rest empty.</small>')}</div>
          <label class="field" for="ruleField"><span>Look in</span><select id="ruleField">${Object.keys(E.RULE_FIELDS).map(k => html`<option value="${k}">${E.RULE_FIELDS[k][0].toUpperCase() + E.RULE_FIELDS[k].slice(1)}</option>`)}</select></label>
          <label class="field" for="ruleWord"><span>Contains</span><input type="text" id="ruleWord" placeholder="albert heijn" autocomplete="off"></label>
          <label class="field" for="ruleDir"><span>Money</span><select id="ruleDir"><option value="">In or out</option><option value="out">Out</option><option value="in">In</option></select></label>
          <label class="field" for="ruleMin"><span>Amount from</span><input type="text" id="ruleMin" inputmode="decimal" placeholder="any" autocomplete="off"></label>
          <label class="field" for="ruleMax"><span>Amount up to</span><input type="text" id="ruleMax" inputmode="decimal" placeholder="any" autocomplete="off"></label>
          <label class="field" for="ruleCat"><span>Put it in</span>${cbxTrigger('ruleCat', '', 'Choose a category', raw(' data-cbx="rule"'))}</label>
          <label class="field" for="ruleTag"><span>And tag it (optional)</span><input type="text" id="ruleTag" placeholder="vacation" maxlength="30" autocomplete="off" list="ruleTagList"><datalist id="ruleTagList">${tags.map(g => html`<option value="${g}"></option>`)}</datalist></label>
          <div class="field" style="align-content:end"><span class="ag-actions"><button class="btn" data-action="rule-add">Add rule</button>${aiBtn('rules', 'Suggest rules with AI')}</span></div>
        </div>
      </details>
      <div class="tx-head"><div class="seg tx-panes" role="radiogroup" aria-label="What to show">${panes.map(([k, t]) => html`<label><input type="radio" name="txPane" value="${k}"${pane === k ? ' checked' : ''}><span>${t}</span></label>`)}</div>${tools}</div>
      ${pane === 'list' ? listHtml : html`<p class="dl-note tx-pane-note">${state.actAcct ? 'All months of this account.' : 'All months, all your transactions.'}</p>${pane === 'merchants' ? merchantsHtml(acctTxns) : tagsPaneHtml(acctTxns)}`}
      <div style="margin-top:10px"><button class="btn small ghost" data-action="txns-clear">Remove all imported transactions</button></div>`;
    restoreRuleForm(kept);
    applyListSearch('bank-txns');
    applyListSearch('bank-rules');
    applyListSearch('bank-merch');
  }
  onAction('bank-cat-clear', () => { state.actCat = ''; renderActuals(state.c); });
