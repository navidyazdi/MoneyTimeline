  import { $, NOW_I, html, join, mLong, onAction } from './core.js';
  import { money, signed } from './state.js';
  import { hideTip } from './charts.js';
  import { openDialog } from './dialog.js';
  import { drawResult } from './charts-mtql.js';
  import { chartTip } from './dashboards.js';
  /* ---------- net worth: your money, plus what you own, minus everything you owe (engine.js: compute → netWorth) ---------- */
  let nwRes = null;   // the chart's numbers, for its tooltip
  export function renderNetWorth(c) {
    const body = $('#netWorthBody');
    if (!body || !c || !c.netWorth) return;
    const i0 = Math.min(Math.max(NOW_I - c.S, 0), c.H - 1), iE = c.H - 1;
    const now = c.netWorth[i0], end = c.netWorth[iE], diff = end - now;
    const owe = c.debtAll[i0];
    const line = (label, values) => ({ label: MTI18n.t(label), unit: 'money', values });
    const res = { type: 'series', by: 'month', buckets: c.months.map(mi => ({ t: 'month', v: mi })),
      lines: [line('Net worth', c.netWorth)].concat(c.hasAssets ? [line('What you own', c.assets)] : [], c.debtAll.some(v => v > 0.5) ? [line('What you owe', c.debtAll)] : []) };
    body.innerHTML = html`<div class="nw-nums" translate="no">
        <div><small>${MTI18n.t('Now')}</small><b>${money(now)}</b></div>
        <div><small>${MTI18n.t('End of the plan')} · ${mLong(c.S + iE)}</small><b>${money(end)}</b><small class="${diff < -0.5 ? 'neg' : 'pos'}">${signed(diff)}</small></div>
      </div>
      <p class="nw-sum" translate="no">${MTI18n.t('Money')} <b>${money(c.total[i0])}</b> + ${MTI18n.t('what you own')} <b>${money(c.assets[i0])}</b> − ${MTI18n.t('what you owe')} <b>${money(owe)}</b></p>
      <div class="db-body" id="nwChart"></div><div class="db-legend" id="nwLegend"></div>
      ${c.hasAssets ? '' : html`<p class="nw-empty"><span>Add what you own, like your home or investments, to count it.</span><button type="button" class="btn small" data-action="nw-add">Add asset</button></p>`}`;
    const chart = $('#nwChart');
    const out = drawResult(res, 'line', Math.max(240, chart.clientWidth || body.clientWidth || 420), 160, new Set());
    chart.innerHTML = out.html;
    nwRes = res;
    $('#nwLegend').innerHTML = out.legend.length > 1 ? join(out.legend.map(x => html`<span class="key"><i class="sw" style="background:${x.color}"></i><span>${x.label}</span></span>`)) : '';
  }
  onAction('nw-add', () => { openDialog('asset'); });
  // the tooltip under the mouse, like on Dashboards (bug found 2026-11-06: the chart showed nothing when hovered)
  {
    const box = $('#netWorthBody');
    if (box) {
      box.addEventListener('pointermove', ev => { if (nwRes) chartTip(ev, box, nwRes, new Set()); });
      box.addEventListener('pointerleave', () => { hideTip(); const l = box.querySelector('.db-hover'); if (l) l.setAttribute('hidden', ''); });
    }
  }
