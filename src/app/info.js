  import { html, raw } from './core.js';
  /* ---------- about ---------- */
  export const APP = {
    name: 'Money Timeline',
    version: '0.43.0',
    released: '2026-12-17',
    author: 'Navid',
    email: 'moneytimeline@navidyazdi.com',
    license: 'MIT',
    repo: 'https://github.com/navidyazdi/MoneyTimeline',
  };
  export const APP_VERSION = APP.version;
  // the newest versions only; every version is in CHANGELOG.md (keep at most 5 here: test/unit/release-notes.test.js)
  export const CHANGELOG = [
    ['0.43.0', '2026-12-18', 'Income & costs is now called Your plan, and it sits right under Overview in the menu, since that’s where your plan is made. Bills now says what it is: not a second list, but the regular costs and loan payments from Your plan, one month at a time, with what’s paid and what’s still to pay, and a button to change a bill in Your plan. People is now on for everyone (Settings can switch it off). The Android app now also comes as an app bundle for Google Play, and the project page shows what Money Timeline does, with short clips of the demo plan. Also fixed: the privacy sentence on the start screen stayed English in Dutch and Persian.'],
    ['0.42.1', '2026-12-18', 'Google Drive backup is now switched on in the iPhone web app: in Settings, sign in with Google, and your plan is backed up to the same place as the Android app’s.'],
    ['0.42.0', '2026-12-18', 'Money Timeline now works on an iPhone without the App Store: open money.navidyazdi.com in Safari, tap Share, then Add to Home Screen, and it opens like an app, also without a connection. The page shows those two taps in a banner, and where the browser offers to install (Chrome on Android) it is one Install button. Google Drive backup now works in the web app too, with the same backup as the Android app, so a plan moves between an iPhone and an Android phone; when Google’s sign-in has run out and a backup is due, Overview asks for one tap. Without Google, Overview reminds you after a week to save a backup, which on an iPhone goes to iCloud Drive through Save to Files. Also fixed: a few Dutch and Persian texts with an apostrophe stayed English, and the full-screen tip slid in sideways.'],
    ['0.41.0', '2026-12-18', 'A savings goal can now follow the real balance of the account it’s kept in: tick Follow the real balance in the goal window, and its progress is what is really in that account, moved on by the account’s bank transactions. Goals in one account share it, the soonest deadline first, and Overview says how far ahead of or behind the plan each one is. Your spending is now also split into fixed costs, flexible spending and non-monthly bills: the Budgets card shows each part for the month and how much flexible money is left, with about how much a day that is, and Cash flow can group by them too. Each category gets a suggested type, which you can change under Income & costs, Categories. Also fixed: goal names that were translated as if they were words, and a few Persian and Dutch texts.'],
    ['0.40.0', '2026-12-17', 'Show me around now has short tours of Bills, Purchases and the Month in review window. With more than one current or savings account, tick Each account on Overview’s balance chart to see every account as its own line. Bank compares months before your plan starts with your plan, too. And a round of fixes: Persian charts and typed amounts read right, text box hints are translated, and a few texts that stayed English in Dutch and Persian are translated now.'],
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

