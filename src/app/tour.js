  import { $, $$, html, raw, tourPlacement, tourScrollsToStart } from './core.js';
  import { state } from './state.js';
  import { render } from './overview.js';
  import { closeSearch, runAction } from './search.js';
  import { markTourSeen, updatePageTour } from './page-tours.js';
  import { openReview } from './review.js';
  import { openDialog } from './dialog.js';
  import { setTab, toast } from './actions.js';
  import { prefs, savePrefs } from './prefs.js';
  import { isLocked } from './vault-ui.js';
  /* ---------- the tour: a spotlight on one part of the page at a time ---------- */
  // A step: { tab, sel (what to light up), card (light up the card around it), title, text, go() (runs first) }
  const goKind = k => () => { setTab('plan'); state.kindTab = k; render(); };
  const closeDlgs = () => $$('dialog[open]').forEach(d => d.close());
  const openRv = () => { if (!$('#reviewDlg').open) openReview(); };
  export const TOURS = {
    data: { title: 'Part 1: put in your numbers', steps: [
      { tab: 'plan', title: 'Welcome to Money Timeline', text: 'This tour has three parts. First you put in your numbers, then you learn to read the overview, and last the advanced parts: time travel, scenarios, the bank and more. You can stop any time and pick it up again under About.' },
      { tab: 'plan', sel: '#s-current', card: true, title: 'Your starting point', text: 'What is in your current account and savings today, the date of those balances, how many months to look ahead, and a buffer: the lowest balance you are comfortable with. Everything else is projected from here.' },
      { go: goKind('income'), sel: '#kindTabs', title: 'One list per kind of money', text: 'Income, regular costs, loans, debts, one-time items, savings transfers and goals each have their own list. The number shows how many items each one has.' },
      { go: goKind('income'), sel: '#addBtn', title: 'Income', text: 'Salary, allowances, benefits: money that arrives on a schedule. Add the day it arrives so the day-by-day view is right, and an end month if it stops.' },
      { go: goKind('expense'), sel: '#itemsPanel', title: 'Regular costs', text: 'Rent, insurance, subscriptions, groceries. Choose how often (monthly, quarterly, in specific months), a category for “Where the money goes”, and optionally a yearly increase. A budget pot keeps what you don’t spend.' },
      { go: goKind('loan'), sel: '#itemsPanel', title: 'Loans', text: 'Loans you repay in installments: give the balance, the interest and the monthly payment, and the plan works out when it is paid off. The original amount shows how far along you are.' },
      { go: goKind('debt'), sel: '#itemsPanel', title: 'Debts', text: 'Money you owe and pay back later: in one go, in parts, or “not planned yet”. It shows in the debt totals until it is paid.' },
      { go: goKind('once'), sel: '#itemsPanel', title: 'One-time items', text: 'A bonus, a tax refund, a sofa: money in or out once. Pick a month, or an exact date.' },
      { go: goKind('saving'), sel: '#itemsPanel', title: 'Savings and goals', text: 'Savings transfers move money to savings on a schedule. A goal (next tab) saves towards a target by a date and works out what to set aside each month.' },
      { go: goKind('categories'), sel: '#kindTabs', title: 'Categories', text: 'Rename, merge or hide categories and give them a monthly budget. They group your spending on the overview and in the bank tab.' },
      { tab: 'agenda', sel: '#tab-agenda', title: 'The agenda', text: 'Birthdays, trips, holidays and tasks like a tax return, next to your money. Give an event a cost to count it, a reminder to see it in time, or make it a task you tick off once it’s done.' },
      { tab: 'plan', sel: '#sync', title: 'Saving', text: 'You never press save: every change is saved right away. This label tells you where and when it was last saved. In the single-file version you can also save into the file itself; in Settings you can download a backup any time.' },
      { tab: 'plan', title: 'Part 1 done', text: 'Your numbers are in. Next: what the overview tells you.', next: 'overview' },
    ] },
    overview: { title: 'Part 2: the overview', steps: [
      { tab: 'overview', when: () => !state.items.length, title: 'Your overview is still empty', text: 'The overview fills up once your plan has numbers. To see what it can show, load the demo plan (a made-up family) and clear it again with \u201cClear examples\u201d when you\u2019re done. Or go back to part 1 and add your own numbers first.', demo: true },
      { tab: 'overview', sel: '#viewBar', title: 'Pick the month you look at', text: 'Everything on the overview is about one month (or one date). Step through months with the arrows, or jump to the start, today or the end of your plan.' },
      { tab: 'overview', sel: '#countdownCard', title: 'Soon and to do', text: 'Agenda events in the next two weeks, reminders you asked for and open tasks. In the last three days a clock counts down.' },
      { tab: 'overview', sel: '#snap', title: 'This month', text: 'Your balance at the end of the month, money in and out, what you set aside and what is left over, and the debt still to pay.' },
      { tab: 'overview', sel: '#kpis', title: 'The whole plan', text: 'The end result of your plan: the total at the end, averages per month, the lowest point and your safety cushion.' },
      { tab: 'overview', sel: '#balChart', card: true, title: 'Balance over time', text: 'Your money month by month. Hover a month to see the numbers; click to look at that month.' },
      { tab: 'overview', sel: '#flowChart', card: true, title: 'Money in and out', text: 'Income above the line, everything that leaves your current account below it.' },
      { tab: 'overview', sel: '#comingCard', title: 'Upcoming', text: 'One-time items, payoffs and the months your plan changes, on a timeline.' },
      { tab: 'overview', sel: '#monthCard', title: 'Month details', text: 'Every item of the month, by type or day by day with the balance after each day. + is money in, − money out.' },
      { tab: 'overview', sel: '#payoffCard', title: 'Loans and debts', text: 'How far along each loan and debt is, and when it will be paid off.' },
      { tab: 'overview', sel: '#whatIfCard', title: 'What if', text: 'Try a change before you make it: a new rent, a raise, a bigger payment. You see what it does to your plan, and nothing changes until you save it as a scenario.' },
      { tab: 'overview', sel: '#netWorthCard', title: 'Net worth', text: 'Your money, plus what you own, minus everything you owe. It shows how your wealth, not only your balance, develops.' },
      { tab: 'overview', sel: '#cats', card: true, title: 'Where the money goes', text: 'Your spending per category. Click one to see what is in it.' },
      { tab: 'overview', sel: '#heatCard', title: 'Calendar heatmap', text: 'A year of days: darker means more money out. Switch between your bank (the past) and your plan (what’s coming); click a day for its details.' },
      { tab: 'overview', sel: '.board-foot', title: 'Make it yours', text: 'Customize the overview: show, hide, fold and move every widget. Each widget also folds with its own arrow. For charts of your own, see Dashboards.' },
      { tab: 'overview', sel: '#recentChanges', title: 'Your last changes', text: 'At the bottom of every page: what you changed last, with undo. “Show all” opens the full history, where you can restore any earlier moment.' },
      { tab: 'overview', title: 'Part 2 done', text: 'You can read the overview. Last part: time travel and the advanced features.', next: 'advanced' },
    ] },
    advanced: { title: 'Part 3: time travel and more', steps: [
      { tab: 'overview', sel: '#vbPick', title: 'Time travel', text: 'Pick any date and the whole page shows that day as if you were there: balances, what is coming, the agenda from then on. Pick a whole month to see the month.' },
      { tab: 'months', sel: '#view-months', title: 'Month by month', text: 'The full table: every month of your plan with income, costs, savings and the balance. Tick “show items” to see every line.' },
      { tab: 'plan', sel: '#scenarioCard', title: 'Scenarios: what if?', text: 'Copy your plan into a scenario and change it freely: a new job, a bigger house, a baby. Each scenario gets its own color, so you always know which plan you are looking at, and Compare plans puts them side by side.' },
      { tab: 'actuals', sel: '#tab-actuals', title: 'The bank', text: 'Import the CSV export of your bank (ING, Rabobank, ABN AMRO, Revolut, bunq and more are recognized). See transactions on a timeline, click one to edit it, and compare what you spent with your plan.' },
      { tab: 'actuals', sel: '#rulesBox', title: 'Automatic categories', text: 'Rules put transactions into categories for you: by a word in the name or description, the type, the direction and the amount.' },
      { tab: 'overview', sel: '#searchBtn', title: 'Search everything', text: 'Pages, settings, your items, transactions, categories. Press Ctrl+K (or /) anywhere.' },
      { tab: 'settings', sel: '#view-settings', title: 'Settings', text: 'Your name, date format and how you enter dates, colors, a password lock, notifications, extra features like People, and backups.' },
      { tab: 'about', sel: '#aboutCard', title: 'About', text: 'Check the calculations on your own plan, read what changed in each version, look up every explanation, and start this tour again.' },
      { tab: 'overview', title: 'That’s the tour', text: 'You know your way around. Under About you can take it again, or follow a short guide such as “Add my salary”.' },
    ] },
    months: { title: 'Tour: Month by month', steps: [
      // on a phone (0.27) the page is one month at a time; these parts are hidden on a computer, so there they are skipped
      { tab: 'months', sel: '#monthList .ml-strip', title: 'One month at a time', text: 'Tap a month to see it, or swipe the month sideways for the next one. Amber or red means your money runs low that month.' },
      { tab: 'months', sel: '#monthList .ml-groups', title: 'Open a group', text: 'Tap a group to see its items, and an item to change it. Tap a number twice to see where it comes from.' },
      { tab: 'months', sel: '.ml-switch', title: 'List or table', text: 'Table shows every month side by side, like on a computer. Your choice is remembered.' },
      { tab: 'months', sel: '#ledger', title: 'Every month in one table', text: 'Each column is a month of your plan. Rows show income, costs, loans, savings and the balance at the end of the month.' },
      { tab: 'months', sel: '#ledgerItems', title: 'Open every group', text: 'Tick “Expand all” to see each item on its own line. You can also open a single group by clicking its name.' },
      { tab: 'months', sel: '#ledger', title: 'Pick a month', text: 'Select a month name to highlight it. It stays selected on the overview too, so you can look at the same month there.' },
      { tab: 'months', sel: '.legend-note', title: 'The colors', text: 'Yellow means below your safety buffer or a current account under zero. Red means your total balance is below zero. Bold amounts are one-time items.' },
      { tab: 'months', sel: '[data-action="export-csv"]', title: 'Take it with you', text: 'Download the table as a spreadsheet (.csv) to open it in Excel or Numbers.' },
    ] },
    dashboards: { title: 'Tour: Dashboards', steps: [
      { tab: 'dashboards', sel: '#dbHead .db-tabs', title: 'Your dashboards', text: 'A dashboard is a page of charts. Click a name to switch, or New to make another one, for example one for your holiday money.' },
      { tab: 'dashboards', sel: '#dbTime', title: 'Time and plan', text: 'Choose the period every chart shows, and which plan or scenario it uses. Charts with their own period keep it.' },
      { tab: 'dashboards', sel: '#dbHead [data-action="db-add"]', title: 'Add a chart', text: 'Make a chart of your own: pick the data, what to group by and the type of chart.' },
      { tab: 'dashboards', go: () => { const b = $('#dbHead [data-action="db-add"]'); if (b && !$('#qbDlg').open) b.click(); }, sel: '#qbQuery', title: 'The query', text: 'The chart builder writes a short query for you, such as “SELECT sum(amount) FROM plan”. You can change the query by hand, and the preview updates as you type.', done: closeDlgs },
      { tab: 'dashboards', sel: '#dbGrid .db-w [data-action="db-wmenu"]', title: 'Chart actions', text: 'The dots on a chart open a menu: edit, show the query, make a copy, move it, or open the chart in a large view.' },
      { tab: 'dashboards', sel: '#dbGrid .db-grip', title: 'Rearrange', text: 'Drag a chart by its handle to move it. The menu can also change its width and move it up or down.' },
      { tab: 'dashboards', sel: '#dbHead [data-action="db-menu"]', title: 'Rename, copy, share', text: 'The dots by the Add chart button rename, copy, export or delete the whole dashboard, and import one from a file.' },
    ] },
    agenda: { title: 'Tour: Agenda', steps: [
      { tab: 'agenda', sel: '#view-agenda [data-action="add-event"]', title: 'Add an event', text: 'A birthday, a trip, a holiday or a task. Give it a date, and a cost if it should count in your plan.' },
      { tab: 'agenda', sel: '#agendaTab', title: 'Your events by month', text: 'Everything coming up, in order, with the balance you will have at the time. Click an event to change it.' },
      { tab: 'agenda', sel: '#agendaTab', title: 'Reminders and tasks', text: 'Add a reminder to see an event in time, or make it a task you tick off once it is done. These also show under “Soon and to do” on the overview.' },
      { tab: 'agenda', sel: '#view-agenda', title: 'Costs count', text: 'An event without a cost does not change your numbers. With a cost, it is taken from your plan in the month it happens.' },
    ] },
    actuals: { title: 'Tour: Bank', steps: [
      { tab: 'actuals', sel: '#view-actuals [data-action="csv-pick"]', title: 'Import your bank', text: 'Download your transactions as CSV in your banking app, then choose the file here. The file stays on your computer. Importing the same file twice adds nothing.' },
      { tab: 'actuals', sel: '#actualsBody', title: 'Your transactions', text: 'Pick a month to see what really happened, next to what your plan expected. Click a transaction to give it a category or fix the amount.' },
      { tab: 'actuals', sel: '#actMonth', title: 'Compare with the plan', text: 'For each category you see what you spent against what the plan says. That shows where reality differs.' },
      { tab: 'actuals', sel: '#rulesBox', title: 'Automatic categories', text: 'Rules sort transactions for you, by a word in the name, the direction or the amount. Add a rule once and it works on every import.' },
      { tab: 'actuals', sel: '#recurBox', title: 'Regular payments', text: 'Payments that come back every month for about the same amount, and are not in your plan yet. Add them in one click so the plan knows about them.' },
      { tab: 'actuals', sel: '#connectCard', title: 'Connections', text: 'Ways to connect more later, such as your bank account directly. Cloud backup is available now.' },
    ] },
    people: { title: 'Tour: People', steps: [
      { tab: 'people', sel: '#peopleExperimental', title: 'Still new', text: 'People is experimental and may change in a later version. Download a backup now and then if you rely on it.' },
      { tab: 'people', sel: '#peopleBody', title: 'Who owes whom', text: 'Keep track of the people you share money with: what you lent, what you borrowed and what is still open.' },
      { tab: 'people', sel: '#view-people', title: 'Add a contact', text: 'Add someone to start. Each person has their own list, so you see at a glance what is open with each of them.' },
    ] },
    settings: { title: 'Tour: Settings', steps: [
      { tab: 'settings', sel: '#set-name', title: 'About you', text: 'Your name, the language, the currency and how dates are shown and typed. Dates are always day first.' },
      { tab: 'settings', sel: '#setColors', title: 'Colors and looks', text: 'Choose light or dark mode and the colors of the page.' },
      { tab: 'settings', sel: '#lockCard', title: 'Password lock', text: 'Lock your plan with a password. It is encrypted on your device; keep the recovery key somewhere safe.' },
      { tab: 'settings', sel: '#notifyCard', title: 'Notifications', text: 'Ask for a nudge before events and payments, and for your monthly check-in.' },
      { tab: 'settings', sel: '#featuresCard', title: 'Extra features', text: 'Switch on parts that are off by default, such as People.' },
      { tab: 'settings', sel: '#backupCard', title: 'Backups', text: 'Download a backup of your plan, or restore an earlier one. A copy in the cloud can follow every change.' },
    ] },
    about: { title: 'Tour: About', steps: [
      { tab: 'about', sel: '#aboutCard .about-check', title: 'Check the calculations', text: 'Runs checks on your plan and on examples with known answers, so you can see that the numbers add up.' },
      { tab: 'about', sel: '#aboutCard .tour-card', title: 'Tours and guides', text: 'Start any tour again here, or follow a short guide for one task, such as adding your salary.' },
      { tab: 'about', sel: '#aboutCard .changelog', title: 'What is new', text: 'What changed in each version, in plain words.' },
      { tab: 'about', sel: '#aboutCard .help-search', title: 'Every explanation', text: 'Every “?” in the app in one place. Search for a word such as buffer or interest.' },
    ] },
    bills: { title: 'Tour: Bills', steps: [
      { tab: 'bills', sel: '#blHead', title: 'One month at a time', text: 'Bills start with this month. Step to the months before and after with the arrows.' },
      { tab: 'bills', sel: '#blKpis', title: 'What you pay', text: 'Your bills this month, what is already paid, what is left and what your bills cost in a year.' },
      { tab: 'bills', sel: '#blMonth', title: 'By the day they are due', text: 'Your bank import ticks off what is paid. Overdue and due soon get a color, so nothing slips. Click a bill to change it.' },
      { tab: 'bills', sel: '#blSubs', title: 'Subscriptions', text: 'Everything in the category Subscriptions, with what it costs a month and a year. Small amounts add up.' },
      { tab: 'bills', sel: '#blLater', title: 'Not every month', text: 'Car tax, a yearly insurance: bills that skip months show here with their month, so they don’t catch you out.' },
    ] },
    purchases: { title: 'Tour: Purchases', steps: [
      { go: goKind('purchases'), sel: '#purchPanel .editor-head [data-action="purchase-add"]', title: 'Add a purchase', text: 'Bought something? Add it with the price, the day and the store. It counts as one-time spending in your plan.' },
      { go: goKind('purchases'), sel: '#purchBody', title: 'Your purchases', text: 'Newest first, with the store and the category. Search to find one again, or click Edit to change it.' },
      { go: goKind('purchases'), sel: '#purchList .pu-thumb', title: 'Receipts', text: 'Add a photo or a PDF of the receipt in the purchase’s window. Tap it to see it full size or save a copy. Receipts go along in your backups.' },
      { go: goKind('purchases'), sel: '#purchList .pu-chips', title: 'Warranty and returns', text: 'Add how long the warranty lasts and the last day to return it. You get a reminder before either one ends.' },
    ] },
    // the Month in review window (review.js): opened for the last month you can look back at when it isn't open yet.
    // Offered only when there is a month to look back at (About, search; the window's own button)
    review: { title: 'Tour: Month in review', steps: [
      { go: openRv, sel: '#reviewDlg .rv-verdict', title: 'The answer first', text: 'One line on how the month went: more or less spending than your plan, and what you kept.' },
      { go: openRv, sel: '#reviewDlg .rv-kpis', title: 'The numbers', text: 'Money in, money out and what you kept, against your plan and the month before. With bank transactions for the month, these are what really happened.' },
      { go: openRv, sel: '#reviewDlg .rv-cats', title: 'Where the money went', text: 'Your biggest categories. With your bank, the mark on each bar is what your plan expected.' },
      { go: openRv, sel: '#reviewDlg .rv-next', title: 'What’s next', text: 'The month after: big one-time items and bills that don’t come every month.' },
      { go: openRv, sel: '#reviewDlg .rv-nav', title: 'Other months', text: 'Step back to earlier months with the arrows. You can also open a review from Month by month or search.' },
    ] },
    salary: { title: 'Add my salary', steps: [
      { go: goKind('income'), sel: '#addBtn', title: 'Go to Income', text: 'Salary is income: it lives under Income & costs, Income. Click Add income (we’ll open it for you).' },
      { go: () => openDialog('income'), sel: '#f-name', card: false, title: 'Name and amount', text: 'Give it a name like “Salary (net)” and the amount that lands in your account each month.' },
      { go: () => { if (!$('#dlg').open) openDialog('income'); }, sel: '#f-every', title: 'How often', text: 'Monthly for most salaries. A holiday allowance paid in May? Choose “In specific months”, or add it as a one-time item.' },
      { go: () => { if (!$('#dlg').open) openDialog('income'); }, sel: '#dlgSave', title: 'Save', text: 'Optionally add the day it arrives and a yearly raise, then Save. The overview updates right away.', done: closeDlgs },
    ] },
    rent: { title: 'Add rent or a bill', steps: [
      { go: goKind('expense'), sel: '#addBtn', title: 'Regular costs', text: 'Rent, energy, insurance and subscriptions are regular costs. Click Add regular cost.' },
      { go: () => openDialog('expense'), sel: '#f-name', title: 'Name, amount, category', text: 'Name it, enter the amount per payment, and choose a category so it shows up in “Where the money goes”.' },
      { go: () => { if (!$('#dlg').open) openDialog('expense'); }, sel: '#dlgSave', title: 'Save', text: 'Add the day it is paid if you know it, then Save.', done: closeDlgs },
    ] },
    loan: { title: 'Add a loan', steps: [
      { go: goKind('loan'), sel: '#addBtn', title: 'Loans', text: 'A car loan, a student loan, a mortgage: click Add loan.' },
      { go: () => openDialog('loan'), sel: '#dlgFields', title: 'Balance, interest, payment', text: 'Enter what is still open, the interest rate and the monthly payment. Add the original amount to see how far along you are.' },
      { go: () => { if (!$('#dlg').open) openDialog('loan'); }, sel: '#dlgSave', title: 'Save', text: 'The plan works out the payoff date and shows it under Loans and debts.', done: closeDlgs },
    ] },
    holiday: { title: 'Plan a holiday', steps: [
      { tab: 'agenda', sel: '#tab-agenda', title: 'The agenda', text: 'Trips go on the agenda, with their dates and cost.' },
      { go: () => openDialog('event'), sel: '#dlgFields', title: 'Dates and cost', text: 'Choose Trip, the first and last day, an estimated cost and where it is paid from (for example a holiday budget pot). Add a reminder to see it coming.' },
      { go: () => { if (!$('#dlg').open) openDialog('event'); }, sel: '#dlgSave', title: 'Save', text: 'Its cost now counts in the month it happens.', done: closeDlgs },
    ] },
    bank: { title: 'Import my bank transactions', steps: [
      { tab: 'actuals', sel: '#tab-actuals', title: 'Download an export', text: 'In your banking app or website, download your transactions as CSV.' },
      { tab: 'actuals', sel: '#csvFile', card: true, title: 'Import it here', text: 'Choose the file. The bank is recognized and the columns are matched; check them and import. Importing the same file twice adds nothing.' },
      { tab: 'actuals', sel: '#actualsBody', title: 'Sort them', text: 'Click a transaction to give it a category or correct the amount. Rules do it for you next time.' },
    ] },
    scenario: { title: 'Try a what-if scenario', steps: [
      { tab: 'plan', sel: '#scenarioCard', title: 'Scenarios', text: 'Make a scenario: a copy of your plan you can change without touching the real one.' },
      { tab: 'plan', sel: '#planRow', title: 'Switch plans', text: 'With scenarios, every plan is a chip under the header: click one to switch. A scenario colors the page so you never mix them up.' },
    ] },
  };
  export const TOUR_GUIDES = ['salary', 'rent', 'loan', 'holiday', 'bank', 'scenario'];
  const TR = { id: '', i: 0, dir: 1 };
  function tourEls() {
    let spot = $('#tourSpot'), box = $('#tourBox');
    if (!spot) {
      document.body.insertAdjacentHTML('beforeend', raw('<div class="tour-spot" id="tourSpot" hidden></div><div class="tour-box" id="tourBox" role="dialog" aria-live="polite" aria-labelledby="tourTitle" hidden></div>'));
      spot = $('#tourSpot'); box = $('#tourBox');
      box.addEventListener('click', ev => { const b = ev.target.closest('[data-tour]'); if (b) tourAct(b.dataset.tour); });
    }
    return { spot, box };
  }
  export function startTour(id) {
    if (!TOURS[id]) return;
    closeSearch(true);
    TR.id = id; TR.i = 0; TR.dir = 1;
    markTourSeen(id);
    if (!prefs.tourOffered) { prefs.tourOffered = true; savePrefs(); const b = $('#tourBanner'); if (b) b.remove(); if ($('#demoBanner [data-action="tour-later"]')) render(); }
    showTourStep();
  }
  function endTour() {
    const t = TOURS[TR.id], s = t && t.steps[TR.i];
    if (s && s.done) s.done();
    TR.id = ''; TR.place = null;
    const { spot, box } = tourEls();
    spot.hidden = box.hidden = true;
    document.body.append(spot, box);
    updatePageTour();
  }
  function tourAct(a) {
    const t = TOURS[TR.id]; if (!t) return;
    const s = t.steps[TR.i];
    if (a === 'end') return endTour();
    if (a === 'demo') { runAction('load-demo'); setTimeout(() => { TR.i = 1; TR.dir = 1; showTourStep(); }, 400); return; }
    if (a === 'next-part') { endTour(); return startTour(s.next); }
    if (a === 'next' && TR.i === t.steps.length - 1) return endTour();
    TR.dir = a === 'back' ? -1 : 1;
    TR.i = Math.max(0, Math.min(t.steps.length - 1, TR.i + TR.dir));
    showTourStep();
  }
  // the room between the sticky header and, on a phone, the bar at the bottom (on a computer that bar is at the side)
  function tourBars() {
    const head = $('header.top'), side = $('#side');
    const top = head && head.getClientRects().length ? Math.max(0, head.getBoundingClientRect().bottom) : 0;
    const sr = side && side.getClientRects().length ? side.getBoundingClientRect() : null;
    return { top, bottom: sr && sr.top > innerHeight / 2 ? sr.top : innerHeight };
  }
  function showTourStep() {
    const t = TOURS[TR.id], s = t.steps[TR.i];
    if (s.tab) { closeDlgs(); if (state.tab !== s.tab) setTab(s.tab); }
    if (s.go) s.go();
    const { spot, box } = tourEls();
    // inside an open window the spotlight has to live in that window, or the window would cover it
    const host = document.querySelector('dialog[open]') || document.body;
    if (spot.parentNode !== host) host.append(spot, box);
    let el = s.sel ? document.querySelector(s.sel) : null;
    if (el && (s.card || (s.card !== false && el.matches('input,select,button') && el.closest('.field')))) el = el.closest(s.card ? '.card,.widget' : '.field') || el;
    if (el && !el.getClientRects().length) el = null;
    // a part of the page that isn't there for this plan (no loans yet, nothing coming soon): skip it
    if ((s.sel && !el && !s.always) || (s.when && !s.when())) {
      const j = TR.i + TR.dir;
      if (j >= 0 && j < t.steps.length) { TR.i = j; return showTourStep(); }
      if (TR.dir < 0) { TR.dir = 1; TR.i = Math.min(t.steps.length - 1, TR.i + 1); return showTourStep(); }
    }
    const last = TR.i === t.steps.length - 1;
    const demoBtn = s.demo ? raw('<button type="button" class="btn small primary" data-tour="demo">Load the demo plan</button>') : '';
    box.innerHTML = html`<p class="tour-part">${t.title} · ${TR.i + 1} of ${t.steps.length}</p><h3 id="tourTitle">${s.title}</h3><p>${s.text}</p>
      <div class="tour-dots">${t.steps.map((_, k) => html`<i${k === TR.i ? raw(' class="on"') : ''}></i>`)}</div>
      ${demoBtn ? html`<div class="tour-demo">${demoBtn}</div>` : ''}<div class="tour-acts"><button type="button" class="btn small ghost" data-tour="end">${last ? 'Close' : 'End tour'}</button><span></span>${TR.i ? raw('<button type="button" class="btn small" data-tour="back">Back</button>') : ''}${s.next ? html`<button type="button" class="btn small primary" data-tour="next-part">Start ${TOURS[s.next].title.split(':')[0].toLowerCase()}</button>` : html`<button type="button" class="btn small primary" data-tour="next">${last ? 'Done' : 'Next'}</button>`}</div>`;
    spot.hidden = box.hidden = false;
    const inBar = el && el.closest('header.top, #side');
    const place = () => {
      if (!el) { spot.style.cssText = 'left:50%;top:40%;width:0;height:0'; box.style.left = Math.max(8, (innerWidth - box.offsetWidth) / 2) + 'px'; box.style.top = Math.max(8, innerHeight * .3) + 'px'; return; }
      // the light on the part (only its top when it is taller than the screen) and the box next to it: ui.js
      const r = el.getBoundingClientRect();
      const pl = tourPlacement({ r, box: { w: box.offsetWidth, h: box.offsetHeight }, bars: tourBars(), vw: innerWidth, inBar: !!inBar });
      spot.style.cssText = `left:${pl.spot.left}px;top:${pl.spot.top}px;width:${pl.spot.width}px;height:${pl.spot.height}px`;
      box.style.left = pl.box.left + 'px';
      box.style.top = pl.box.top + 'px';
    };
    TR.place = place;
    if (el && !inBar) {
      // in the middle of the screen when the box still fits above or under it; else it starts just under the sticky header
      const B = tourBars();
      if (tourScrollsToStart(el.offsetHeight, box.offsetHeight, B)) { el.style.scrollMarginTop = (B.top + 18) + 'px'; el.scrollIntoView({ block: 'start' }); el.style.scrollMarginTop = ''; }
      else el.scrollIntoView({ block: 'center' });
    }
    place();
    setTimeout(place, 120);
    const f = box.querySelector('[data-tour="next"],[data-tour="next-part"]'); if (f) f.focus({ preventScroll: true });
  }
  window.addEventListener('resize', () => { if (TR.id) showTourStep(); });
  window.addEventListener('scroll', () => { if (TR.id && TR.place) TR.place(); }, { passive: true, capture: true });
  document.addEventListener('keydown', ev => {
    if (!TR.id) return;
    if (ev.key === 'Escape') { ev.preventDefault(); endTour(); }
    else if (ev.key === 'ArrowRight' && !ev.target.closest('input,textarea,select')) tourAct('next');
    else if (ev.key === 'ArrowLeft' && !ev.target.closest('input,textarea,select')) tourAct('back');
  }, true);
  /* ---------- windows: a soft close, and a click outside closes a window you didn't change ---------- */
  (() => {
    const P = HTMLDialogElement.prototype, nativeClose = P.close, nativeShow = P.showModal;
    const still = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollLock = () => document.documentElement.classList.toggle('scroll-lock', !!document.querySelector('dialog[open]:modal') || !!(document.getElementById('hsearch') && !document.getElementById('hsearch').hidden));
    const endFade = d => { clearTimeout(d._closeT); d.classList.remove('closing'); d.style.removeProperty('display'); if (d._fadeBg) { d._fadeBg.remove(); d._fadeBg = null; } };
    P.close = function (rv) {
      if (!this.open) return;
      const wasModal = this.matches(':modal');
      nativeClose.call(this, rv);
      scrollLock();
      if (still() || !wasModal) return;
      endFade(this);
      // a backdrop that fades out, and the window shown (not modal any more) while it fades
      const bg = document.createElement('div');
      bg.className = 'dlg-fade-bg';
      document.body.appendChild(bg);
      this._fadeBg = bg;
      this.classList.add('closing');
      this.style.display = 'block';
      this._closeT = setTimeout(() => endFade(this), 180);
    };
    P.showModal = function () {
      endFade(this);
      this._dirty = false;
      this._openedAt = Date.now();
      const r = nativeShow.call(this);
      scrollLock();
      return r;
    };
    // what you type counts as a change (a name, an amount, a note); picking an option (money in or out, how often, a
    // tick) doesn't: it is quick to pick again, so a click outside still closes the window (bug found 2026-11-05)
    const TYPED = /^(text|number|search|email|url|tel|password|date|month|time)$/;
    document.addEventListener('input', ev => {
      const t = ev.target, d = t.closest && t.closest('dialog');
      if (d && (t.tagName === 'TEXTAREA' || t.isContentEditable || (t.tagName === 'INPUT' && TYPED.test(t.type)))) d._dirty = true;
    }, true);
    // a window that closes by itself (a <form method="dialog"> button, like Done in Appearance) skips close() above:
    // let the page scroll again then too (bug found 2026-11-07: after changing the theme the page didn't scroll)
    document.addEventListener('close', () => scrollLock(), true);   // close doesn't bubble
    // Esc closes softly too (each window's own cancel handling still runs)
    document.addEventListener('cancel', ev => { const d = ev.target; if (d instanceof HTMLDialogElement && !ev.defaultPrevented) { ev.preventDefault(); d.close(); } }, true);   // cancel doesn't bubble
    document.addEventListener('click', ev => {
      const d = ev.target;
      if (!(d instanceof HTMLDialogElement) || !d.open || d.id === 'dashDlg') return;   // Customize the overview has its own Cancel
      // the rest of a double-click that opened the window isn't a click outside it (bug found 2026-11-01)
      if (Date.now() - (d._openedAt || 0) < 500) return;
      const r = d.getBoundingClientRect();
      if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) return;
      // changed = a typed field still differs from how the window opened: after a note is added (the box empty
      // again) or text typed and removed, a click outside closes it (bug found 2026-11-06: the note window nudged)
      const typedNow = [...d.querySelectorAll('input, textarea')].some(t => (t.tagName === 'TEXTAREA' || TYPED.test(t.type)) && t.value !== t.defaultValue);
      if (!d._dirty || !typedNow) { d.close(); return; }
      d.classList.remove('nudge'); void d.offsetWidth; d.classList.add('nudge');   // changed: stay open, so nothing is lost
      setTimeout(() => d.classList.remove('nudge'), 340);
    });
  })();

  /* ---------- small screens: a tip to use full screen ---------- */
  export const FS_TIP_KEY = 'money-timeline-fullscreen-tip';
  export function fullscreenTip() {
    const old = $('#fsTip');
    const smallScreen = window.screen && screen.width * screen.height <= 1728 * 1117;   // 14-inch laptops and smaller
    const mouse = window.matchMedia && matchMedia('(pointer: fine)').matches;
    const isFull = !!document.fullscreenElement || (window.innerHeight >= screen.height - 2 && window.innerWidth >= screen.width - 2);
    let snoozed = false;
    try { snoozed = +(localStorage.getItem(FS_TIP_KEY) || 0) > Date.now(); } catch (e) { /* ignore */ }
    const show = smallScreen && mouse && document.fullscreenEnabled && !isFull && !snoozed && !isLocked();
    if (!show) { if (old) old.remove(); return; }
    if (old) return;
    document.body.insertAdjacentHTML('beforeend', html`<div class="fs-tip" id="fsTip" role="status"><span>On this small screen we recommend using the app in full screen.</span><button type="button" class="btn small primary" data-action="fullscreen">Use full screen</button><button type="button" class="sc-x" data-action="fullscreen-later" aria-label="Not now">×</button></div>`);
  }
  export async function goFullscreen() {
    try { await document.documentElement.requestFullscreen(); } catch (e) { toast('Your browser didn’t allow full screen. Press F11 instead.'); return; }
    const tip = $('#fsTip'); if (tip) tip.remove();
    toast('Thanks for paying attention!');
  }
  document.addEventListener('fullscreenchange', fullscreenTip);
  window.addEventListener('resize', () => { clearTimeout(fullscreenTip.t); fullscreenTip.t = setTimeout(fullscreenTip, 300); });

