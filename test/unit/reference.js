// An independent, deliberately simple model of the plan, written separately from engine.js.
// It walks month by month and works out every payment from the plain rules, so the tests can compare the two.
// Scope: plans that start on the 1st, without budget pots or agenda costs (those are covered by other tests).
'use strict';

const monthOf = s => { const [y, m] = s.split('-').map(Number); return y * 12 + m - 1; };

// how many times the yearly increase has happened between the reference month R (exclusive) and m (inclusive)
function increases(R, m, month1) {
  let k = 0;
  for (let x = R + 1; x <= m; x++) if (x % 12 === month1 - 1) k++;
  return k;
}
function priceOf(it, m, S) {
  const g = (it.growth || 0) / 100, t = it.growthMonth || 1;
  const known = (it.yearAmounts || []).slice().sort((a, b) => a.year - b.year);
  if (known.length) {
    // the price year starts in the month of the yearly change
    let y = Math.floor(m / 12);
    if (m % 12 < t - 1) y--;
    const k = known.filter(x => x.year <= y).pop();
    if (k) return k.amount * Math.pow(1 + g, y - k.year);
  }
  const R = Math.max(it.start ? monthOf(it.start) : S, S);
  return it.amount * (m <= R ? 1 : Math.pow(1 + g, increases(R, m, t)));
}
function isDue(it, m, S) {
  const s = it.start ? monthOf(it.start) : S, e = it.end ? monthOf(it.end) : Infinity;
  if (m < s || m > e) return false;
  if (it.payMonths && it.payMonths.length) return it.payMonths.includes(m % 12 + 1);
  return (m - s) % (it.every || 1) === 0;
}

function reference(settings, items) {
  const S = monthOf(settings.startMonth), H = settings.horizon;
  let cur = settings.openingCurrent, sav = settings.openingSavings;
  const loans = items.filter(it => it.kind === 'loan').map(it => ({ it, b: it.balance }));
  const goals = items.filter(it => it.kind === 'goal').map(it => ({ it, have: it.have || 0 }));
  const out = [];
  for (let i = 0; i < H; i++) {
    const m = S + i;
    let inn = 0, spent = 0;
    for (const it of items) {
      if (it.active === false) continue;
      if (it.kind === 'income' && isDue(it, m, S)) { const v = priceOf(it, m, S); cur += v; inn += v; }
      if (it.kind === 'expense' && isDue(it, m, S)) { const v = priceOf(it, m, S); cur -= v; spent += v; }
      if (it.kind === 'saving' && isDue(it, m, S)) { const v = priceOf(it, m, S); cur -= v; sav += v; }
      if (it.kind === 'once' && monthOf(it.month) === m) {
        const acct = it.account === 'savings' ? 'sav' : 'cur', sign = it.dir === 'in' ? 1 : -1;
        if (acct === 'sav') sav += sign * it.amount; else cur += sign * it.amount;
        if (sign > 0) inn += it.amount; else spent += it.amount;
      }
      if (it.kind === 'debt' && it.plan !== 'later') {
        const first = monthOf(it.month), parts = it.plan === 'split' ? it.parts : 1;
        if (m >= first && m < first + parts) { cur -= it.amount / parts; spent += it.amount / parts; }
      }
    }
    for (const L of loans) {
      const it = L.it;
      if (it.active === false || L.b <= 0.005 || m < (it.start ? monthOf(it.start) : S)) continue;
      const interest = L.b * it.rate / 1200;
      let due = it.payment;
      if (it.mode === 'linear') {
        const n = monthOf(it.end) - monthOf(it.start) + 1;
        due = Math.min(it.balance / n, L.b) + interest;
      }
      if (it.extraMonthly) due += it.extraMonthly;
      const p = Math.min(due, L.b + interest);
      L.b = L.b + interest - p;
      cur -= p; spent += p;
    }
    for (const G of goals) {
      const it = G.it, dl = monthOf(it.deadline);
      if (m > dl || G.have >= it.target - 0.005) continue;
      const n = dl - S + 1;
      const per = it.monthly || (it.target - (it.have || 0)) / n;
      const c = Math.min(per, it.target - G.have);
      G.have += c; cur -= c; sav += c;
    }
    out.push({ mi: m, cur, sav, total: cur + sav, inn, spent, debt: loans.reduce((a, L) => a + Math.max(0, L.b), 0) });
  }
  return out;
}

module.exports = { reference, monthOf };
