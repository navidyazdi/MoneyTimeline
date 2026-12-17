  import { $, $$, DATE_RE, E, addDays, dFull, dYear, dayOf, daysIn, html, isoOf, join, mIdx, mMid, num, okMonth, onAction, raw, todayIso, uname } from './core.js';
  import { catLabel, exact, money, state } from './state.js';
  import { HOST, removeItem } from './storage.js';
  import { addFile, deleteFile, exportFiles, filesSize, getFile, importFiles } from './files.js';
  import { render } from './overview.js';
  import { editAttr } from './focus.js';
  import { applyListSearch, searchBox } from './listsearch.js';
  import { setPick } from './picker.js';
  import { dlg, openDialog, updateWhen } from './dialog.js';
  import { ask, setTab, toast } from './actions.js';
  /* ---------- purchases: what you bought, with the store, the receipts, the warranty and the return window ----------
     A purchase is a one-time item (money out) with `purchase` details (engine.js: normPurchase). The receipts are files
     (files.js); here they are added in the item's window, shown as thumbnails in the list, and opened full size. */
  const isPurchase = it => E.isPurchase(it);
  // a new purchase: bought today
  export const purchasePre = () => { const t = todayIso(); return { dir: 'out', purchase: {}, month: t.slice(0, 7), day: +t.slice(8, 10) }; };
  export function newPurchase() { openDialog('once', purchasePre()); }
  // every receipt the plans point to: the one you have open, the main plan and the scenarios. `except`: an item that
  // is about to go (in the plan you have open; a copy of it in a scenario still counts)
  export function fileRefs(except) {
    const lists = [state.items.filter(x => x.id !== except)];
    if (state.active !== 'main' && state.mainStash) lists.push(state.mainStash.items);
    state.scenarios.forEach(s => { if (s.id !== state.active) lists.push(s.items); });
    return E.purchaseFileIds(lists);
  }

  /* ----- thumbnails: drawn empty, then filled in once the file is read ----- */
  const URLS = new Map();   // file id -> { url, type, name } (object URLs live as long as the page)
  const FILE_ICON = raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.8h8l4 4v14.4H6z"/><path d="M14 2.8v4h4"/></svg>');
  const BAG_ICON = raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1 12.5H6z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/></svg>');
  export const BAG_SVG = BAG_ICON;
  async function fileInfo(id) {
    if (URLS.has(id)) return URLS.get(id);
    const f = await getFile(id);
    const info = !f ? { missing: true } : f.locked ? { locked: true } : { url: URL.createObjectURL(f.blob), type: f.type, name: f.name, size: f.size, blob: f.blob };
    if (!info.missing) URLS.set(id, info);
    return info;
  }
  function forgetFile(id) { const i = URLS.get(id); if (i && i.url) URL.revokeObjectURL(i.url); URLS.delete(id); }
  // fill every empty thumbnail under `root`
  function fillThumbs(root) {
    $$('[data-thumb]:not([data-done])', root || document).forEach(async el => {
      el.dataset.done = '1';
      const info = await fileInfo(el.dataset.thumb);
      if (info.url && info.type === 'image/jpeg') el.innerHTML = html`<img src="${info.url}" alt="">`;
      else if (info.url) el.innerHTML = html`${FILE_ICON}<small>PDF</small>`;
      else { el.classList.add('gone'); el.title = MTI18n.t(info.locked ? 'This receipt is locked with another password.' : 'This receipt isn’t on this device.'); }
    });
  }

  /* ----- the receipts in the item's window ----- */
  // RC: the window's receipts while it is open; added: stored since it opened (gone again on Cancel); removed: taken
  // off (deleted once you save, unless another plan or item still uses them)
  const RC = { ids: [], added: [], removed: [], busy: 0, on: false };
  export function receiptsField(when) {
    return html`<div class="field wide rc-field" data-when="${when}"><span>Receipts</span><div class="rc-list" id="rcList"></div><div class="rc-add"><label class="btn small" for="rcFile">${FILE_ICON}Add a receipt</label><input type="file" id="rcFile" accept="image/*,application/pdf" multiple hidden><small>A photo or a PDF (up to 5 MB). On a phone you can take the photo now. Photos are made smaller, so they take little space.</small></div><p class="form-error rc-err" id="rcErr" role="alert" hidden></p></div>`;
  }
  export function startReceipts(item) {
    RC.on = !!$('#rcList', dlg);
    RC.ids = item && isPurchase(item) && Array.isArray(item.purchase.files) ? item.purchase.files.slice() : [];
    RC.added = []; RC.removed = []; RC.busy = 0;
    drawReceipts();
  }
  export const receiptIds = () => RC.ids.slice();
  export const receiptsBusy = () => RC.busy > 0;
  function drawReceipts() {
    const box = $('#rcList', dlg);
    if (!box) return;
    box.innerHTML = join([RC.ids.map((id, k) => html`<div class="rc-item"><button type="button" class="rc-thumb" data-thumb="${id}" data-action="receipt-open" data-file="${id}" data-files="${RC.ids.join(',')}" aria-label="Open receipt ${k + 1}"></button><button type="button" class="linkbtn rc-del" data-rc-del="${id}" aria-label="Remove receipt ${k + 1}">Remove</button></div>`),
      RC.busy ? html`<div class="rc-item rc-busy" role="status"><span class="rc-thumb"><span class="spin-dot"></span></span><small>Adding…</small></div>` : '']);
    fillThumbs(box);
  }
  dlg.addEventListener('change', async ev => {
    if (ev.target.id !== 'rcFile') return;
    const files = Array.from(ev.target.files || []);
    ev.target.value = '';
    const err = $('#rcErr', dlg);
    err.hidden = true;
    for (const f of files) {
      if (RC.ids.length >= E.MAX_PURCHASE_FILES) { err.textContent = MTI18n.t('A purchase can have up to 20 receipts.'); err.hidden = false; break; }
      RC.busy++; drawReceipts();
      try { const meta = await addFile(f); if (RC.on) { RC.ids.push(meta.id); RC.added.push(meta.id); } else deleteFile(meta.id); }
      catch (e) { err.textContent = MTI18n.t(e && e.user ? e.message : 'The receipt couldn’t be added.'); err.hidden = false; }
      finally { RC.busy--; drawReceipts(); }
    }
  });
  dlg.addEventListener('click', ev => {
    const del = ev.target.closest('[data-rc-del]');
    if (del) {
      const id = del.dataset.rcDel;
      RC.ids = RC.ids.filter(x => x !== id);
      if (RC.added.includes(id)) { RC.added = RC.added.filter(x => x !== id); deleteFile(id); forgetFile(id); }
      else RC.removed.push(id);
      drawReceipts();
      return;
    }
    // quick dates: a warranty of 1, 2 or 3 years, a return window of 14 or 30 days, from the day you bought it
    const q = ev.target.closest('[data-pq]');
    if (q) {
      const w = String(($('#f-when', dlg) || {}).value || ''), from = DATE_RE.test(w) ? w : okMonth(w) ? w + '-01' : todayIso();
      let to;
      if (q.dataset.months) { const m = mIdx(from.slice(0, 7)) + +q.dataset.months; to = isoOf(Math.floor(m / 12), m % 12, Math.min(+from.slice(8, 10), daysIn(m))); }
      else to = addDays(from, +q.dataset.days);
      const pick = $('#f-' + q.dataset.pq, dlg);
      if (pick) { setPick(pick, to); pick.dispatchEvent(new Event('change', { bubbles: true })); updateWhen(); }
    }
  });
  // saved: what you took off goes now (unless something else uses it); nothing is cleaned up on close any more
  export function receiptsSaved() {
    const refs = fileRefs();
    RC.removed.filter(id => !refs.has(id)).forEach(id => { deleteFile(id); forgetFile(id); });
    RC.added = []; RC.removed = []; RC.on = false;
  }
  // closed without saving: receipts added in the window go again
  dlg.addEventListener('close', () => {
    if (!RC.on) return;
    const refs = fileRefs();
    RC.added.filter(id => !refs.has(id)).forEach(id => { deleteFile(id); forgetFile(id); });
    RC.added = []; RC.removed = []; RC.on = false;
  });

  /* ----- the Purchases list (Income & costs, Purchases) ----- */
  const boughtOn = it => okMonth(it.month) ? it.month + '-' + String(dayOf(it) || 1).padStart(2, '0') : '';
  const dateOfIso = iso => dFull(mIdx(iso.slice(0, 7)), +iso.slice(8, 10));
  const daysLeft = n => n === 0 ? 'last day today' : n === 1 ? '1 day left' : `${n} days left`;
  // "Warranty until 3 Mar 2028", "Return by 2 Jan · 5 days left"
  function purchaseChips(it, today) {
    const st = E.purchaseStatus(it, today || todayIso()), out = [];
    if (st.warranty) {
      const w = st.warranty;
      out.push(w.state === 'ended' ? html`<span class="chip neutral">Warranty ended ${dateOfIso(w.until)}</span>`
        : html`<span class="chip ${w.state === 'soon' ? 'warn' : 'good'}">Warranty until ${dateOfIso(w.until)}</span>`);
    }
    if (st.ret && st.ret.state !== 'ended') {
      const r = st.ret, d = dYear(mIdx(r.by.slice(0, 7)), +r.by.slice(8, 10));
      out.push(r.state === 'soon' ? html`<span class="chip warn">Return by ${d} · ${daysLeft(r.days)}</span>` : html`<span class="chip neutral">Return by ${d}</span>`);
    }
    return out;
  }
  function purchaseRow(it, today) {
    const p = it.purchase, files = p.files || [], d = boughtOn(it);
    const when = d ? dateOfIso(d) : okMonth(it.month) ? mMid(mIdx(it.month)) : '';
    const meta = [when, p.store ? uname(p.store) : '', catLabel(it.category || 'Other'), files.length ? (files.length === 1 ? '1 receipt' : `${files.length} receipts`) : ''].filter(Boolean);
    const chips = purchaseChips(it, today);
    const thumb = files.length
      ? html`<button type="button" class="pu-thumb" data-thumb="${files[0]}" data-action="receipt-open" data-file="${files[0]}" data-files="${files.join(',')}" aria-label="Open the receipt of ${it.name || 'this purchase'}"></button>`
      : html`<span class="pu-thumb none" aria-hidden="true">${BAG_ICON}</span>`;
    return html`<li class="pu-row${it.active === false ? ' off' : ''}" data-id="${it.id}"${editAttr(it)}>${thumb}<div class="pu-main"><div class="pu-top"><b class="pu-name">${uname(it.name, 'Untitled')}</b><span class="pu-amt num neg">\u2212${exact(num(it.amount))}</span></div><div class="pu-meta">${meta.map(m => html`<span class="pu-m">${m}</span>`)}</div>${chips.length ? html`<div class="pu-chips">${chips}</div>` : ''}${p.notes ? html`<p class="pu-notes" translate="no" dir="auto">${p.notes}</p>` : ''}</div><span class="acts"><button class="btn small" data-action="edit" data-id="${it.id}">Edit</button><button class="btn small ghost" data-action="del" data-id="${it.id}">Delete</button></span></li>`;
  }
  export function renderPurchases() {
    const box = $('#purchBody');
    if (!box) return;
    const today = todayIso();
    const list = state.items.filter(isPurchase).sort((a, b) => boughtOn(b).localeCompare(boughtOn(a)) || String(a.name).localeCompare(String(b.name)));
    if (!list.length) { box.innerHTML = html`<div class="chart-empty pu-empty">${BAG_ICON}<p>No purchases yet. When you buy something, add it here with the receipt: you’ll see it in your plan, and get a reminder before the warranty or the return window ends.</p><button class="btn primary" data-action="purchase-add">Add purchase</button></div>`; return; }
    const total = list.filter(it => it.active !== false).reduce((a, it) => a + num(it.amount), 0);
    const soon = list.filter(it => { const s = E.purchaseStatus(it, today); return (s.warranty && s.warranty.state === 'soon') || (s.ret && s.ret.state === 'soon'); }).length;
    box.innerHTML = html`<p class="pu-sum"><b class="pu-m">${list.length === 1 ? '1 purchase' : `${list.length} purchases`}</b><span class="pu-m">${money(total)} in total</span>${soon ? html`<span class="pu-m warn-text">${soon === 1 ? '1 needs a look soon' : `${soon} need a look soon`}</span>` : ''}</p>${searchBox('purchases', list.length, 'Search purchases…', '#purchList .pu-row')}<ul class="pu-list" id="purchList">${list.map(it => purchaseRow(it, today))}</ul>`;
    applyListSearch('purchases');
    fillThumbs(box);
  }
  onAction('purchase-add', () => { newPurchase(); });
  onAction('purchases-open', () => { state.kindTab = 'purchases'; setTab('plan'); render(); });

  /* ----- a receipt full size ----- */
  const fileDlg = $('#fileDlg');
  const FV = { ids: [], k: 0 };
  async function showReceipt() {
    const id = FV.ids[FV.k], view = $('#fileView');
    $('#fileCount').textContent = FV.ids.length > 1 ? MTI18n.t('{} of {}').replace('{}', FV.k + 1).replace('{}', FV.ids.length) : '';
    $('#filePrev').hidden = $('#fileNext').hidden = FV.ids.length < 2;
    $('#filePrev').disabled = FV.k === 0; $('#fileNext').disabled = FV.k === FV.ids.length - 1;
    view.innerHTML = html`<p class="muted">Opening…</p>`;
    const info = await fileInfo(id);
    if (FV.ids[FV.k] !== id) return;   // you moved on while it opened
    $('#fileName').textContent = info.name || '';
    $('#fileSave').hidden = !info.url;
    if (!info.url) { view.innerHTML = html`<p class="muted">${info.locked ? 'This receipt is locked with another password.' : 'This receipt isn’t on this device. It may have been deleted, or added on another device that didn’t send it.'}</p>`; return; }
    if (info.type === 'image/jpeg') view.innerHTML = html`<img src="${info.url}" alt="Receipt">`;
    else if (navigator.pdfViewerEnabled) view.innerHTML = html`<iframe src="${info.url}" title="Receipt"></iframe>`;
    else view.innerHTML = html`<div class="fv-pdf">${FILE_ICON}<p>This receipt is a PDF. Save a copy to open it with your PDF app.</p></div>`;
  }
  function openReceipt(id, ids) {
    FV.ids = ids && ids.length ? ids : [id];
    FV.k = Math.max(0, FV.ids.indexOf(id));
    if (typeof fileDlg.showModal === 'function') fileDlg.showModal(); else fileDlg.setAttribute('open', '');
    showReceipt();
  }
  onAction('receipt-open', b => { openReceipt(b.dataset.file, String(b.dataset.files || '').split(',').filter(Boolean)); });
  $('#filePrev').addEventListener('click', () => { if (FV.k > 0) { FV.k--; showReceipt(); } });
  $('#fileNext').addEventListener('click', () => { if (FV.k < FV.ids.length - 1) { FV.k++; showReceipt(); } });
  fileDlg.addEventListener('keydown', ev => { if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { const fwd = (ev.key === 'ArrowRight') !== (document.documentElement.dir === 'rtl'); if (fwd) $('#fileNext').click(); else $('#filePrev').click(); } });
  fileDlg.addEventListener('close', () => { $('#fileView').innerHTML = ''; });
  $('#fileSave').addEventListener('click', async () => {
    const info = await fileInfo(FV.ids[FV.k]);
    if (!info.blob) return;
    const name = info.name || 'receipt';
    if (HOST && typeof HOST.download === 'function') { try { await HOST.download(name, info.blob); } catch (e) { toast('Couldn’t save the receipt.'); } return; }
    const a = document.createElement('a');
    a.href = info.url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  });

  /* ----- deleting a purchase: its receipts too, if you want ----- */
  export function askDeletePurchase(it) {
    const refs = fileRefs(it.id), own = (it.purchase.files || []).filter(id => !refs.has(id));
    const n = own.length;
    ask({
      title: `Delete \u201c${it.name || 'this purchase'}\u201d?`,
      body: html`<p>This will remove it from your plan. You can undo it later under Change history. To leave it out only for now, switch it off with \u201cIn plan\u201d instead.</p>${n ? html`<label class="field check" for="delReceipts"><input type="checkbox" id="delReceipts" checked><span>${n === 1 ? 'Also delete its receipt' : `Also delete its ${n} receipts`}<span class="check-hint">Receipts can’t be brought back with Undo. Untick this to keep them for now.</span></span></label>` : ''}`,
      ok: 'Delete', danger: true,
    }).then(y => {
      if (!y) return;
      const files = n && ($('#delReceipts') || {}).checked;
      removeItem(it.id);
      if (files) { own.forEach(id => { deleteFile(id); forgetFile(id); }); toast(n === 1 ? 'Deleted, with its receipt.' : `Deleted, with its ${n} receipts.`); }
    });
  }

  /* ----- backups: the receipts go in the backup file ----- */
  // Up to 25 MB of receipts go in automatically (a year of photos is a few MB); more than that, you choose, because
  // such a file is slow to download and to send. Returns what to add to the backup ({} for nothing), or null to stop.
  const AUTO_BACKUP_BYTES = 25 * 1024 * 1024;
  export async function backupReceipts() {
    const ids = Array.from(fileRefs());
    if (!ids.length) return {};
    const size = await filesSize(ids);
    if (size > AUTO_BACKUP_BYTES) {
      const y = await ask({ title: 'Put your receipts in the backup?', body: html`<p>Your receipts take ${(Math.round(size / 104857.6) / 10).toLocaleString()} MB. With them, the backup is complete but big; without them, it holds your plan only and your receipts stay on this device.</p>`, ok: 'With receipts', cancel: 'Without receipts' });
      if (!y) return {};
    }
    const files = await exportFiles(ids);
    return files.length ? { files } : {};
  }
  // a restored backup with receipts: they are put back here (and on the server)
  export async function restoreReceipts(list) {
    if (!Array.isArray(list) || !list.length) return;
    const n = await importFiles(list);
    URLS.forEach((_, id) => forgetFile(id));
    if (n) { toast(n === 1 ? 'Your receipt is back too.' : `Your ${n} receipts are back too.`); render(); }
  }
