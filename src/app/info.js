  import { html, raw } from './core.js';
  /* ---------- about ---------- */
  export const APP = {
    name: 'Money Timeline',
    version: '0.37.0',
    released: '2026-12-17',
    author: 'Navid',
    email: 'moneytimeline@navidyazdi.com',
    license: 'MIT',
    repo: 'https://github.com/navidyazdi/MoneyTimeline',
  };
  export const APP_VERSION = APP.version;
  // the newest versions only; every version is in CHANGELOG.md (keep at most 5 here: test/unit/release-notes.test.js)
  export const CHANGELOG = [
    ['0.37.0', '2026-12-17', 'The Android app can now back up your plan to your own Google Drive, like WhatsApp does with chats. Sign in once under Settings, Google Drive backup, and it backs up daily, weekly or monthly when you open or leave the app, or only when you tap Back up now. Your receipts go along, each one sent once, and come back when you restore. On a new phone, choose Restore from Google Drive on the first screen. With a password set, the backup and the receipts are encrypted.'],
    ['0.36.0', '2026-12-17', 'Keep track of what you buy. Add a purchase with the store, a note, the receipt (a photo or PDF) and how long the warranty lasts, and find it under Income & costs, Purchases. Money Timeline reminds you before the warranty or the return window ends. Receipts stay on your device (and on your own server with the Docker app), are encrypted with your password, and go along in downloaded backups.'],
    ['0.35.0', '2026-12-17', 'When a month ends, Overview shows “November in review”: how much came in, went out and what you kept, against your plan and the month before. Open it for your biggest categories, where you spent more or less than planned, prices that changed, and what’s coming next month. It uses your bank transactions when you have them and tells you when it’s your plan only. Look back at earlier months from Month by month, a month’s header or search.'],
    ['0.34.0', '2026-12-17', 'You can now have more than one account: a joint account next to your own, or a second savings account. Add them under Starting point and pick the account when you add an item. Month by month and the Overview show each balance on its own, and you get a warning when one account runs below zero even if your total is fine. Bank imports and check-ins work per account too.'],
    ['0.33.0', '2026-12-17', 'New page: Bills. See what you pay this month by due day: your bank import ticks off what\'s paid, and the page warns you about bills that are overdue or due in the next few days. Subscriptions show what each one costs a month and a year, with a total. Bills that don\'t come every month, like car tax or a yearly insurance, show with their month for the next 12 months, and prices that changed can be updated right there.'],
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
    // made from a purchase (engine.js: purchaseEvents), not chosen in the event window
    warranty: { label: 'Warranty', color: 'var(--s2)', auto: true },
    returnby: { label: 'Return window', color: 'var(--s4)', auto: true },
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

