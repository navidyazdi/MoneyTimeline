/*
 * Money Timeline - demo plan: a made-up family of four (two working parents, a toddler and a baby on the way)
 * that uses every feature, for showing the app to someone. All dates are relative to the day it is loaded.
 * Copyright (c) 2026 Navid Yazdi. MIT License.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTDemo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function plan(now) {
    now = now || new Date();
    const S = now.getFullYear() * 12 + now.getMonth();
    const Y = now.getFullYear();
    const key = i => Math.floor(i / 12) + '-' + String(i % 12 + 1).padStart(2, '0');
    const m = k => key(S + k);                                  // k months from the start
    const next = mo => { let k = 1; while ((S + k) % 12 !== mo - 1) k++; return k; };   // months until the next given month (1-12)
    const date = (k, day) => { const i = S + k, dim = new Date(Math.floor(i / 12), i % 12 + 1, 0).getDate(); return m(k) + '-' + String(Math.min(day, dim)).padStart(2, '0'); };
    const ex = it => Object.assign({ active: true, example: true }, it);
    const HOL = 'demo-pot-holidays', HOME = 'demo-pot-home';

    const items = [
      // income: both parents work
      { id: 'demo-sal-daan', kind: 'income', name: 'Salary Daan (net)', amount: 3750, day: 24, weekend: 'before', growth: 2.5, growthMonth: 1, important: true },
      { id: 'demo-sal-sanne', kind: 'income', name: 'Salary Sanne (net, 4 days)', amount: 2950, day: 25, weekend: 'before', growth: 2.5, growthMonth: 1 },
      { id: 'demo-kinderbijslag', kind: 'income', name: 'Kinderbijslag (child benefit)', amount: 290, payMonths: [1, 4, 7, 10], day: 1 },
      { id: 'demo-kot', kind: 'income', name: 'Kinderopvangtoeslag (childcare benefit)', amount: 1080, day: 20, end: m(30) },

      // regular costs, by category
      { id: 'demo-daycare', kind: 'expense', name: 'Daycare (3 days a week)', category: 'Children', amount: 1850, day: 1, end: m(30), important: true, growth: 4, growthMonth: 1 },
      { id: 'demo-bso', kind: 'expense', name: 'After-school care', category: 'Children', amount: 640, day: 1, start: m(31) },
      { id: 'demo-diapers', kind: 'expense', name: 'Diapers and baby supplies', category: 'Children', amount: 95, end: m(20) },
      { id: 'demo-kidsclothes', kind: 'expense', name: 'Children’s clothes and shoes', category: 'Children', amount: 70 },
      { id: 'demo-swim', kind: 'expense', name: 'Swimming lessons', category: 'Children', amount: 78, day: 3, start: m(8) },
      { id: 'demo-groceries', kind: 'expense', name: 'Groceries', category: 'Groceries', amount: 1050 },
      { id: 'demo-energy', kind: 'expense', name: 'Energy (gas and electricity)', category: 'Utilities', amount: 205, day: 5, growth: 3, growthMonth: 1 },
      { id: 'demo-water', kind: 'expense', name: 'Drinking water', category: 'Utilities', amount: 24, day: 5 },
      { id: 'demo-internet', kind: 'expense', name: 'Internet and two phones', category: 'Subscriptions', amount: 96, day: 12 },
      { id: 'demo-streaming', kind: 'expense', name: 'Streaming services', category: 'Subscriptions', amount: 31, day: 8 },
      { id: 'demo-zvw', kind: 'expense', name: 'Zorgverzekering (health insurance, 2 adults)', category: 'Insurance', amount: 318, day: 1, growth: 5, growthMonth: 1, yearAmounts: [{ year: Y, amount: 318 }, { year: Y + 1, amount: 336 }], important: true },
      { id: 'demo-home-ins', kind: 'expense', name: 'Home and contents insurance', category: 'Insurance', amount: 41, day: 1 },
      { id: 'demo-mrb', kind: 'expense', name: 'Motorrijtuigenbelasting (car tax)', category: 'Car & transport', amount: 231, every: 3, start: m(1), day: 15, growth: 4, growthMonth: 1, yearAmounts: [{ year: Y, amount: 231 }] },
      { id: 'demo-gem', kind: 'expense', name: 'Gemeentelijke belastingen (OZB, afval, riool)', category: 'Housing', amount: 118, day: 28, payMonths: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], growth: 5, growthMonth: 1 },
      { id: 'demo-ws', kind: 'expense', name: 'Waterschapsbelasting (water board)', category: 'Housing', amount: 46, day: 28, payMonths: [3, 4, 5, 6, 7, 8, 9, 10], growth: 6, growthMonth: 1 },
      { id: 'demo-lease', kind: 'expense', name: 'Lease car', category: 'Car & transport', amount: 489, day: 18, end: m(26) },
      { id: 'demo-fuel', kind: 'expense', name: 'Fuel, parking and public transport', category: 'Car & transport', amount: 230 },
      { id: 'demo-gym', kind: 'expense', name: 'Gym (2 people)', category: 'Health', amount: 70, day: 2 },
      { id: 'demo-going-out', kind: 'expense', name: 'Going out and babysitter', category: 'Going out', amount: 160 },
      { id: HOL, kind: 'expense', name: 'Holiday budget', category: 'Travel', amount: 300, day: 26, pot: true },
      { id: HOME, kind: 'expense', name: 'Furniture and home budget', category: 'Furniture & home', amount: 120, day: 26, pot: true },
      { id: 'demo-magazine', kind: 'expense', name: 'Magazine (cancelled, kept for comparison)', category: 'Subscriptions', amount: 14, active: false },

      // loans: every type
      { id: 'demo-mortgage', kind: 'loan', name: 'Mortgage (annuity part)', mode: 'balance', balance: 248000, original: 290000, rate: 3.9, payment: 1210, day: 1, excludeDebt: true, important: true },
      { id: 'demo-mortgage-io', kind: 'loan', name: 'Mortgage (interest-only part)', mode: 'interest', balance: 55000, rate: 3.6, day: 1, excludeDebt: true },
      { id: 'demo-kitchen', kind: 'loan', name: 'Kitchen loan', mode: 'balance', balance: 11800, original: 15000, rate: 6.9, payment: 280, day: 28, extraMonthly: 100, extraFrom: m(3), extras: [{ month: m(next(5)), amount: 1500 }] },
      { id: 'demo-duo', kind: 'loan', name: 'Study loan Sanne (DUO)', mode: 'balance', balance: 18400, original: 24500, rate: 2.57, payment: 142, day: 27 },
      { id: 'demo-solar', kind: 'loan', name: 'Solar panels', mode: 'linear', balance: 6000, original: 7200, rate: 1.9, start: m(0), end: m(47), day: 10 },
      // what the family owns besides money (net worth): the house the mortgage is for, and a small investment account
      { id: 'demo-home', kind: 'asset', name: 'Our home', assetType: 'home', amount: 385000, growth: 3 },
      { id: 'demo-invest', kind: 'asset', name: 'Investment account', assetType: 'investments', amount: 8400, growth: 5 },
      { id: 'demo-phone', kind: 'loan', name: 'Phone installments', mode: 'until', payment: 32, start: m(0), end: m(13), day: 22 },

      // debts
      { id: 'demo-parents', kind: 'debt', name: 'Parents (car deposit)', amount: 2500, original: 3000, plan: 'split', month: m(2), day: 1, parts: 5 },
      { id: 'demo-tax', kind: 'debt', name: 'Belastingdienst (tax to pay back)', amount: 640, plan: 'lump', month: m(5), day: 1, important: true },
      { id: 'demo-friend', kind: 'debt', name: 'Friend (festival tickets)', amount: 180, plan: 'later' },

      // one-time items
      { id: 'demo-vg-daan', kind: 'once', dir: 'in', name: 'Holiday allowance Daan', amount: 3200, month: m(next(5)), day: 24 },
      { id: 'demo-vg-sanne', kind: 'once', dir: 'in', name: 'Holiday allowance Sanne', amount: 2450, month: m(next(5)), day: 25 },
      { id: 'demo-13th', kind: 'once', dir: 'in', name: '13th month Daan', amount: 3750, month: m(next(12)), day: 18 },
      { id: 'demo-refund', kind: 'once', dir: 'in', name: 'Tax refund (mortgage interest)', amount: 1240, month: m(4) },
      { id: 'demo-stroller', kind: 'once', dir: 'out', name: 'Stroller for the baby', amount: 690, month: m(3), category: 'Children', important: true },
      { id: 'demo-bed', kind: 'once', dir: 'out', name: 'Toddler bed and wardrobe', amount: 540, month: m(5), day: 14, account: 'pot:' + HOME, category: 'Furniture & home' },
      { id: 'demo-car-repair', kind: 'once', dir: 'out', name: 'Car repair (expected)', amount: 900, month: m(7), account: 'savings', category: 'Car & transport' },
      { id: 'demo-gift', kind: 'once', dir: 'in', name: 'Gift from grandparents (into savings)', amount: 500, month: m(6), account: 'savings' },

      // savings and goals
      { id: 'demo-emergency', kind: 'saving', name: 'Emergency fund', amount: 100, day: 26 },
      { id: 'demo-kids-savings', kind: 'saving', name: 'Children’s savings accounts', amount: 50, day: 26, growth: 0 },
      { id: 'demo-goal-car', kind: 'goal', name: 'Own car when the lease ends', target: 9000, have: 1500, deadline: m(26), spend: true, category: 'Car & transport', important: true },
      { id: 'demo-goal-reno', kind: 'goal', name: 'Bathroom renovation', target: 6500, have: 0, deadline: m(30), monthly: 100 },

      // agenda
      { id: 'demo-ev-mila', kind: 'event', name: 'Mila’s birthday', type: 'birthday', start: (Y - 2) + '-' + m(4).slice(5) + '-09', repeat: 'yearly', cost: 250, costFrom: 'current', costCategory: 'Gifts' },
      { id: 'demo-ev-daan', kind: 'event', name: 'Daan’s birthday', type: 'birthday', start: '1990-' + m(7).slice(5) + '-21', repeat: 'yearly' },
      { id: 'demo-ev-sanne', kind: 'event', name: 'Sanne’s birthday', type: 'birthday', start: '1991-' + m(2).slice(5) + '-03', repeat: 'yearly', cost: 120, costCategory: 'Gifts' },
      { id: 'demo-ev-baby', kind: 'event', name: 'Baby due (parental leave starts)', type: 'other', start: date(6, 12), important: true, note: 'Check the daycare plan for two children' },
      { id: 'demo-ev-summer', kind: 'event', name: 'Summer holiday in France', type: 'trip', start: date(next(7), 18), end: date(next(7), 31), cost: 2600, costFrom: 'pot:' + HOL, costCategory: 'Travel' },
      { id: 'demo-ev-sint', kind: 'event', name: 'Sinterklaas', type: 'holiday', start: (Y - 1) + '-12-05', repeat: 'yearly', cost: 150, costCategory: 'Gifts' },
      { id: 'demo-ev-wedding', kind: 'event', name: 'Wedding of friends (maybe)', type: 'other', start: date(9, 13), tentative: true, cost: 400, costCategory: 'Gifts', countCost: false },
      { id: 'demo-ev-tax', kind: 'event', name: 'Tax return (aangifte inkomstenbelasting)', type: 'task', task: true, start: (Y - 1) + '-03-01', end: (Y - 1) + '-05-01', repeat: 'yearly', remind: 14, doneOn: [(Y - 1) + '-03-01'], note: 'Done once it\u2019s filed' },
      { id: 'demo-ev-apk', kind: 'event', name: 'Car inspection (APK)', type: 'task', task: true, start: (() => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(), end: (() => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 12); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })(), remind: 7, cost: 45, costCategory: 'Car & transport' },
    ].map(ex);

    const settings = {
      currency: 'EUR', locale: 'en-US', startMonth: m(0), startDay: 1, horizon: 36,
      openingCurrent: 3850, openingSavings: 14200, buffer: 6000,
      pots: { [HOL]: 900, [HOME]: 350 },
      history: [
        { date: date(-2, 1), at: date(-2, 1) + 'T09:00:00.000Z', planned: true, plannedCur: 3610, plannedSav: 13350, plannedPots: 820, plannedTotal: 17780, actualCur: 3355, actualSav: 13350, actualPots: 790, actualTotal: 17495 },
        { date: date(-1, 1), at: date(-1, 1) + 'T09:00:00.000Z', planned: true, plannedCur: 3720, plannedSav: 13800, plannedPots: 1030, plannedTotal: 18550, actualCur: 3905, actualSav: 13800, actualPots: 1080, actualTotal: 18785 },
      ],
      // own category for the children, two unused defaults hidden, and budgets to compare with the bank
      categories: { added: ['Children'], hidden: ['Education', 'Other'], budgets: { Groceries: 1000, Children: 2100, 'Going out': 150, Subscriptions: 130, 'Car & transport': 750 } },
      example: true,
    };

    // scenarios: copies of the plan with one change each
    const clone = x => JSON.parse(JSON.stringify(x));
    const faster = clone(items);
    faster.find(i => i.id === 'demo-kitchen').extraMonthly = 350;
    const baby = clone(items).concat([
      ex({ id: 'demo-daycare-2', kind: 'expense', name: 'Daycare for the baby (2 days)', category: 'Children', amount: 1350, day: 1, start: m(10), growth: 4, growthMonth: 1 }),
      ex({ id: 'demo-kot-2', kind: 'income', name: 'Extra childcare benefit', amount: 820, day: 20, start: m(10) }),
    ]);
    baby.find(i => i.id === 'demo-sal-sanne').amount = 2580;
    const scenarios = [
      { id: 'demo-sc-kitchen', name: 'Pay off the kitchen loan faster', color: 'orange', settings: clone(settings), items: faster },
      { id: 'demo-sc-baby', name: 'Daycare for both, Sanne works 3.5 days', color: 'violet', settings: clone(settings), items: baby },
    ];

    // last month's bank transactions, already sorted into categories
    // merchant, description and type as a bank export gives them
    const typeOf = (name, amount) => amount > 0 ? 'Overschrijving' : /albert heijn|jumbo|shell|etos|zeeman|restaurant/i.test(name) ? 'Betaalautomaat' : /naar /i.test(name) ? 'Online bankieren' : 'Incasso';
    const t = (day, amount, name, cat) => { const type = typeOf(name, amount); return { id: 'demo-tx-' + day + '-' + Math.abs(amount), date: date(-1, day), amount, name, desc: type === 'Betaalautomaat' ? `Pasvolgnr 001 ${String(9 + day % 10).padStart(2, '0')}:${String(day * 7 % 60).padStart(2, '0')}` : type === 'Incasso' ? 'Maandelijkse incasso' : '', type, cat }; };
    const txns = [
      t(1, -1210.00, 'Hypotheek ABN AMRO', 'Loans & debts'), t(1, -165.00, 'Hypotheek rente aflossingsvrij', 'Loans & debts'),
      t(1, -1850.00, 'Kinderopvang De Vlinder', 'Children'), t(1, -318.00, 'Zilveren Kruis zorgverzekering', 'Insurance'),
      t(2, -70.00, 'Basic-Fit', 'Health'), t(3, -86.45, 'Albert Heijn 1234', 'Groceries'), t(5, -205.00, 'Vattenfall energie', 'Utilities'),
      t(6, -54.10, 'Jumbo Utrecht', 'Groceries'), t(8, -31.00, 'Netflix Spotify', 'Subscriptions'), t(9, -112.30, 'Albert Heijn 1234', 'Groceries'),
      t(11, -48.00, 'Shell tankstation', 'Car & transport'), t(12, -96.00, 'KPN internet mobiel', 'Subscriptions'), t(13, -64.99, 'Zeeman kinderkleding', 'Children'),
      t(14, -132.80, 'Albert Heijn 1234', 'Groceries'), t(16, -38.50, 'Etos luiers', 'Children'), t(18, -489.00, 'Leaseplan', 'Car & transport'),
      t(19, -72.00, 'Restaurant De Haven', 'Going out'), t(20, 1080.00, 'Belastingdienst toeslagen', 'Income'), t(21, -98.75, 'Jumbo Utrecht', 'Groceries'),
      t(24, 3750.00, 'Salaris Daan', 'Income'), t(25, 2950.00, 'Salaris Sanne', 'Income'), t(26, -300.00, 'Naar spaarrekening', 'Ignore (transfer)'),
      t(26, -420.00, 'Naar potjes vakantie en huis', 'Ignore (transfer)'), t(27, -142.00, 'DUO studieschuld', 'Loans & debts'),
      t(28, -380.00, 'Rabobank lening keuken', 'Loans & debts'), t(28, -118.00, 'Gemeente Utrecht belastingen', 'Housing'), t(29, -144.20, 'Albert Heijn 1234', 'Groceries'),
    ];
    const rules = [
      { word: 'albert heijn', field: 'name', dir: 'out', max: 250, cat: 'Groceries' }, { word: 'jumbo', field: 'name', cat: 'Groceries' }, { word: 'kinderopvang', cat: 'Children' },
      { word: 'salaris', cat: 'Income' }, { word: 'spaarrekening', cat: 'Ignore (transfer)' },
    ];


    // People (shows when the People feature is switched on in Settings)
    const people = {
      contacts: [{ id: 'demo-p-sam', name: 'Sam', note: '' }, { id: 'demo-p-lena', name: 'Lena', note: '' }, { id: 'demo-p-jan', name: 'Opa Jan', note: '' }],
      entries: [
        { id: 'demo-pe-1', contact: 'demo-p-sam', date: date(-2, 12), amount: 120, dir: 'gave', note: 'Festival tickets' },
        { id: 'demo-pe-2', contact: 'demo-p-sam', date: date(-1, 3), amount: 60, dir: 'got', note: 'Paid back half' },
        { id: 'demo-pe-3', contact: 'demo-p-lena', date: date(-1, 18), amount: 42.5, dir: 'got', note: 'Dinner for my birthday' },
        { id: 'demo-pe-4', contact: 'demo-p-jan', date: date(-3, 5), amount: 250, dir: 'got', note: 'Loan for the stroller' },
      ],
    };
    return { app: 'money-timeline', version: 2, settings, items, scenarios, actuals: { txns, rules }, people };
  }

  return { plan };
});
