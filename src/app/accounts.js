  import { $, $$, E, html, onAction, raw, todayIso, uid } from './core.js';
  import { fmtInputNum, money, pa, settings, state } from './state.js';
  import { persistLocal, saveSettings, updatePlan } from './storage.js';
  import { render } from './overview.js';
  import { renderActuals } from './bank.js';
  import { ask, toast } from './actions.js';
  /* ---------- several accounts (0.33): a joint account, a second savings account ---------- */
  // The accounts of the plan you have open (engine.js accountsOf): without settings.accounts there are two, 'current'
  // and 'savings'. The first of each type is the main one: items that name no account use it.
  export const accounts = () => E.accountsOf(settings());
  const acctsOf = type => accounts().filter(a => a.type === type);
  // more than one account of a type: only then do item windows ask which one
  export const manyOf = type => acctsOf(type).length > 1;
  // more than the one current account and one savings account every plan has
  export const multiAccounts = () => accounts().length > 2;
  export const acctName = id => { const a = accounts().find(x => x.id === id); return a ? a.name : ''; };
  // the account an item's field points at (its id, or the main one of the type)
  export const acctValue = (raw0, type) => E.resolveAccount(accounts(), raw0, type);
  // goals that follow an account (0.41): how they really stand, from the account's balance and its bank transactions
  export const goalsReal = c => c ? E.goalReal(settings(), state.items, c, state.txns, todayIso()) : {};
  // [[id, name]] for a select
  export const acctOptions = type => accounts().filter(a => !type || a.type === type).map(a => [a.id, a.name]);
  // how many items and bank transactions name an account
  function acctUses(id) {
    const items = state.items.filter(it => it.account === id || it.toAccount === id || it.costFrom === id);
    const txns = state.txns.filter(t => t.acct === id);
    return { items, txns };
  }

  /* ---------- the Starting point card: your accounts and their balances ---------- */
  const ACCT_TYPE_HEAD = { current: 'Current accounts', savings: 'Savings accounts' };
  let acctShownKey = null;
  const acctRow = (a, k, n) => html`<div class="acct-row" data-id="${a.id}">
      <input type="text" class="acct-name" value="${a.name}" maxlength="60" autocomplete="off" aria-label="Name of the account" translate="no">
      <input type="text" class="acct-bal" inputmode="decimal" data-fmt="money" data-dec="2" data-neg="1" autocomplete="off" value="${fmtInputNum(a.opening, 2)}" aria-label="Balance on the start date">
      <span class="acct-btns">
        <button type="button" class="icon-btn" data-action="acct-move" data-id="${a.id}" data-d="-1" aria-label="Move up" title="Move up"${k === 0 ? raw(' disabled') : ''}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg></button>
        <button type="button" class="icon-btn" data-action="acct-move" data-id="${a.id}" data-d="1" aria-label="Move down" title="Move down"${k === n - 1 ? raw(' disabled') : ''}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
        <button type="button" class="icon-btn" data-action="acct-del" data-id="${a.id}" aria-label="Remove this account" title="${n === 1 ? 'Your plan needs at least one' : 'Remove'}"${n === 1 ? raw(' disabled') : ''}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </span>
    </div>`;
  const acctAddBtns = () => html`<span class="ag-actions"><button type="button" class="btn small" data-action="acct-add" data-type="current">Add a current account</button><button type="button" class="btn small" data-action="acct-add" data-type="savings">Add a savings account</button></span>`;
  export function renderAccountsBox(st) {
    const box = $('#acctBox');
    if (!box) return;
    const list = st.accounts || null;
    $$('.legacy-acct').forEach(el => { el.hidden = !!list; });
    // drawn again only when accounts come or go or change places, so typing in them keeps its place
    const key = list ? list.map(a => a.id + ':' + a.type).join('|') : '';
    if (key !== acctShownKey) {
      acctShownKey = key;
      box.innerHTML = !list ? html`<div class="acct-intro"><p>A joint account, or a second savings account? Add it to see each balance on its own.</p>${acctAddBtns()}</div>`
        : html`<div class="acct-head"><h3>Your accounts</h3><small>Balance on the start date</small></div>
          ${['current', 'savings'].map(t => { const of = list.filter(a => a.type === t); return html`<div class="acct-group"><h4>${ACCT_TYPE_HEAD[t]}</h4>${of.map((a, k) => acctRow(a, k, of.length))}</div>`; })}
          <div class="acct-foot">${acctAddBtns()}<small>The first of each kind is where money goes when an item doesn’t name an account.</small></div>`;
      return;
    }
    if (!list) return;
    list.forEach(a => {
      const r = box.querySelector(`.acct-row[data-id="${CSS.escape(a.id)}"]`);
      if (!r) return;
      const nm = r.querySelector('.acct-name'), bal = r.querySelector('.acct-bal');
      if (document.activeElement !== nm) nm.value = a.name;
      if (document.activeElement !== bal) bal.value = fmtInputNum(a.opening, 2);
    });
  }
  // the accounts as they are in the card
  function readAcctBox() {
    const st = settings(), byId = new Map((st.accounts || []).map(a => [a.id, a]));
    return $$('#acctBox .acct-row').map(r => {
      const a = byId.get(r.dataset.id);
      if (!a) return null;
      const name = r.querySelector('.acct-name').value.trim().slice(0, 60);
      return { id: a.id, name: name || a.name, type: a.type, opening: Math.round(pa(r.querySelector('.acct-bal').value) * 100) / 100 };
    }).filter(Boolean);
  }
  function saveAcctBox() {
    clearTimeout(acctBoxTimer);
    const list = readAcctBox(), now = settings().accounts || [];
    if (!list.length || JSON.stringify(list) === JSON.stringify(now.map(a => ({ id: a.id, name: a.name, type: a.type, opening: a.opening })))) return;
    saveSettings({ accounts: list });
  }
  let acctBoxTimer = null;
  document.addEventListener('input', ev => { if (ev.target.closest && ev.target.closest('#acctBox .acct-row')) { clearTimeout(acctBoxTimer); acctBoxTimer = setTimeout(saveAcctBox, 600); } });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.closest && t.closest('#acctBox .acct-row')) saveAcctBox();
    // the Bank page: which account a CSV file comes from, and which account's transactions to show
    if (t.id === 'csvMine' && state.csv) state.csv.mine = t.value;
    if (t.id === 'actAcct') { state.actAcct = t.value; renderActuals(state.c); }
  });
  // current accounts first, then savings, each in your order
  const acctsByType = list => list.filter(a => a.type === 'current').concat(list.filter(a => a.type === 'savings'));
  onAction('acct-add', btn => {
    saveAcctBox();
    const st = settings(), type = btn.dataset.type === 'savings' ? 'savings' : 'current';
    // the first time, the current account and savings you had become the first two accounts
    const list = st.accounts ? st.accounts.map(a => Object.assign({}, a))
      : [{ id: uid(), name: MTI18n.t('Current account'), type: 'current', opening: st.openingCurrent }, { id: uid(), name: MTI18n.t('Savings'), type: 'savings', opening: st.openingSavings }];
    const n = list.filter(a => a.type === type).length + 1;
    const a = { id: uid(), name: MTI18n.t(type === 'savings' ? 'Savings {}' : 'Current account {}').replace('{}', n), type, opening: 0 };
    list.push(a);
    state.nextLabel = `Added the account “${a.name}”`;
    saveSettings({ accounts: acctsByType(list) });
    const inp = $(`#acctBox .acct-row[data-id="${CSS.escape(a.id)}"] .acct-name`);
    if (inp) { inp.focus(); inp.select(); }
  });
  onAction('acct-move', btn => {
    saveAcctBox();
    const list = (settings().accounts || []).slice(), k = list.findIndex(a => a.id === btn.dataset.id);
    if (k < 0) return;
    const type = list[k].type, d = +btn.dataset.d;
    // the next one of the same type up or down
    let j = k + d;
    while (j >= 0 && j < list.length && list[j].type !== type) j += d;
    if (j < 0 || j >= list.length) return;
    [list[k], list[j]] = [list[j], list[k]];
    state.nextLabel = 'Changed the order of your accounts';
    saveSettings({ accounts: list });
    const b = $(`#acctBox [data-action="acct-move"][data-id="${CSS.escape(btn.dataset.id)}"][data-d="${d}"]`);
    if (b && !b.disabled) b.focus();
  });
  onAction('acct-del', btn => {
    saveAcctBox();
    const st = settings(), list = st.accounts || [], a = list.find(x => x.id === btn.dataset.id);
    if (!a) return;
    const others = list.filter(x => x.type === a.type && x.id !== a.id);
    if (!others.length) { toast('Your plan needs at least one account of each kind.'); return; }
    // what used this account moves to the main one that is left
    const to = others[0], uses = acctUses(a.id), n = uses.items.length + uses.txns.length;
    const parts = [];
    if (uses.items.length === 1) parts.push(`1 item uses it. It moves to ${to.name}.`);
    else if (uses.items.length) parts.push(`${uses.items.length} items use it. They move to ${to.name}.`);
    if (uses.txns.length === 1) parts.push(`1 bank transaction moves to ${to.name}.`);
    else if (uses.txns.length) parts.push(`${uses.txns.length} bank transactions move to ${to.name}.`);
    if (Math.abs(a.opening) >= 0.005) parts.push(`Its balance of ${money(a.opening)} is no longer counted.`);
    ask({ title: `Remove “${a.name}”?`, body: parts.length ? html`${parts.map(p => html`<p>${p}</p>`)}` : '', ok: n ? 'Move and remove' : 'Remove', danger: true }).then(yes => {
      if (!yes) return;
      const swap = v => v === a.id ? to.id : v;
      const items = uses.items.length ? state.items.map(it => {
        if (it.account !== a.id && it.toAccount !== a.id && it.costFrom !== a.id) return it;
        const x = Object.assign({}, it);
        ['account', 'toAccount', 'costFrom'].forEach(k => { if (x[k] === a.id) x[k] = swap(x[k]); });
        if (x.kind === 'saving' && x.account && x.account === x.toAccount) delete x.account;   // a transfer to itself: from the main current account
        return x;
      }) : state.items;
      const txns = uses.txns.length ? state.txns.map(t => t.acct === a.id ? Object.assign({}, t, { acct: to.id }) : t) : state.txns;
      state.nextLabel = `Removed the account “${a.name}”`;
      updatePlan({ items, txns, settingsDoc: Object.assign({}, st, { accounts: list.filter(x => x.id !== a.id), example: false }) });
      render();
      persistLocal();
    });
  });
