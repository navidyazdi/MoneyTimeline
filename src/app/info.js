  import { html, raw } from './core.js';
  /* ---------- about ---------- */
  export const APP = {
    name: 'Money Timeline',
    version: '0.32.0',
    released: '2026-12-17',
    author: 'Navid',
    email: 'moneytimeline@navidyazdi.com',
    license: 'MIT',
    repo: 'https://github.com/navidyazdi/MoneyTimeline',
  };
  export const APP_VERSION = APP.version;
  // the newest versions only; every version is in CHANGELOG.md (keep at most 5 here: test/unit/release-notes.test.js)
  export const CHANGELOG = [
    ['0.32.0', '2026-12-17', 'Bank shows prices that changed: when your bank paid a monthly bill or income at another amount than your plan has, twice in a row (your insurance went from €132 to €139.50, a subscription got dearer, a raise), it says so with both amounts. Update the plan takes the new amount, also for items with a yearly increase; Keep leaves the plan as it is and asks again only when the price moves once more.'],
    ['0.31.0', '2026-12-17', 'Money Timeline speaks Persian (فارسی). Choose it in Settings, Language: the whole app turns right to left, with the menu on the right and arrows that point the way you read, while amounts keep their sign and currency in the right order (−€1,200) and the cash flow chart still runs from left to right. Dates use Persian month names on the usual calendar. Your own words and the demo plans stay as they are.'],
    ['0.30.0', '2026-12-17', 'An easier start. An empty plan offers two ways in: fill in your plan yourself (recommended: you know what’s coming, about 10 minutes), or start blank with your bank statement. That one says plainly what it can and can’t do: it finds the payments that come back every month and you add them with one click each, but a statement can’t show a yearly bill, a raise, a loan that ends or a trip you save for. After the import, the Bank page shows what to do next until your plan has something in it. And Edit plan has a clearer name: Income & costs (Inkomsten en kosten).'],
    ['0.29.0', '2026-12-16', 'Every category has an icon. The app\'s own categories come with one (🏠 Housing, 🛒 Groceries, 🚗 Car & transport…), and the ones you add get one from their name (🧸 for children, 🐾 for pets, also in Dutch); you can change any of them in Edit plan, Categories: tap the icon, pick one or type any emoji, or choose No icon. The icons show in Cash flow, Month by month, Edit plan, Bank transactions, the spending table and the category list.'],
    ['0.28.0', '2026-12-16', 'New page: Cash flow, where the money goes. A flow chart shows what comes in (each income), the money in, and where it goes: what you keep, split over your current account, savings and budget pots, and every category with the items in it (or, with By type, regular costs, loans and debts and one-time spending with their categories). Choose a month, quarter, year, the whole plan or your own dates, and step back and forward with the arrows. On top: money in, money out, in minus out and your savings rate. Point at a part to light up its path and see its amount and share; double-click an item to change it. A list under the chart has the same numbers, and on a phone it shows what is in each group. The numbers are the same as in Month by month, also for a few days: dated payments count on their day, the rest is spread over the month. Under More on a phone.'],
  ];

  export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'CAD', 'AUD', 'TRY', 'AED'];

  export const KINDS = {
    income: { tab: 'Income', add: 'Add income', title: 'income', hint: 'Money that arrives on a schedule: salary, allowances, rent you receive. Add the day of the month if it matters, and an end month if it stops.' },
    expense: { tab: 'Regular costs', add: 'Add regular cost', title: 'regular cost', hint: 'Bills and budgets that repeat: rent, lease car, subscriptions, groceries, and monthly budgets for travel or furniture.' },
    loan: { tab: 'Loans', add: 'Add loan', title: 'loan', hint: 'Loans you repay in monthly installments. Give the outstanding balance and interest rate to get a payoff date, or just the month of the last payment.' },
    debt: { tab: 'Debts', add: 'Add debt', title: 'debt', hint: 'Money you owe and pay back later, in one go or in a few parts. Choose a month or an exact date, or leave it open if you don’t know yet.' },
    once: { tab: 'One-time', add: 'Add one-time item', title: 'one-time item', hint: 'Single events: a bonus, tax refund or gift coming in, or a purchase like a sofa going out. Pick just a month, or an exact date.' },
    saving: { tab: 'Savings', add: 'Add savings transfer', title: 'savings transfer', hint: 'Money you move to savings on a schedule. It stays yours, so it counts toward your balance but not toward spending.' },
    goal: { tab: 'Goals', add: 'Add savings goal', title: 'savings goal', hint: 'Save towards a target by a month, for example a car or a wedding. The page works out what to set aside each month and moves it to savings.' },
    asset: { tab: 'Assets', add: 'Add asset', title: 'asset', hint: 'What you own besides the money in your accounts: your home, investments, a pension, a car. It doesn’t change your balance; it counts toward your net worth (your money plus what you own, minus everything you owe).' },
    event: { tab: 'Agenda', add: 'Add event', title: 'event', hint: 'Birthdays, trips, holidays or anything you want to see next to your money. Give an event a cost to count it as spending.' },
  };
  export const KIND_ORDER = ['income', 'expense', 'loan', 'debt', 'once', 'saving', 'goal', 'asset'];
  export const ASSET_TYPES = { home: 'Home', investments: 'Investments', pension: 'Pension', car: 'Car', other: 'Other' };
  export const EV_TYPES = {
    birthday: { label: 'Birthday', color: 'var(--s5)' },
    trip: { label: 'Trip', color: 'var(--s1)' },
    holiday: { label: 'Holiday', color: 'var(--s4)' },
    task: { label: 'Task or deadline', color: 'var(--s3)' },
    other: { label: 'Other', color: 'var(--s6)' },
  };
  export const IMP_SVG = raw('<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M8 4.1v4.6" stroke="var(--surface)" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="11.7" r="1.15" fill="var(--surface)"/></svg>');
  export const impBadge = () => html`<span class="imp" role="img" aria-label="Important">${IMP_SVG}</span>`;

  // Fixed categorical order (validated palette): slots 1..6
  export const FLOW = [
    { key: 'income', label: 'Income', color: 'var(--s1)', up: true },
    { key: 'extra', label: 'One-time income', color: 'var(--s2)', up: true },
    { key: 'costs', label: 'Regular costs', color: 'var(--s3)' },
    { key: 'loans', label: 'Loans & debts', color: 'var(--s4)' },
    { key: 'spend', label: 'One-time spending', color: 'var(--s5)' },
    { key: 'saved', label: 'Set aside', color: 'var(--s6)' },
  ];
  export const SLOTS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];

  export const ICON = {
    good: raw('<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'),
    warn: raw('<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 2.2l6.3 11.3H1.7z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 6.6v3.1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="8" cy="11.8" r="1" fill="currentColor"/></svg>'),
    crit: raw('<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'),
  };
  export const chip = (kind, text) => html`<span class="chip ${kind}">${ICON[kind] || ''}${text}</span>`;

