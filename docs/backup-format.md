# Money Timeline: the backup file and the plan data

This describes the data Money Timeline stores: what is in a backup (`money-timeline-backup-YYYY-MM-DD.json`), in the
page file, on the server and in the cloud. It is written for people and AI agents who need to read or check that data.

The code is the source of truth. When this file and the code disagree, the code wins:

- `src/app/storage.js`, `planPayload()` and `applyPayload()`: what is saved and how it is read back
- `src/engine.js`, `normSettings()`: the settings and their defaults
- `src/query.js`, `normDashboards()`: dashboards and their charts
- `src/app/dialog.js`, `readForm()`: which fields each kind of item gets when you save it
- `src/engine.js`, `flattenPlan()` and `diffPlans()`: the change history
- `src/vault.js`: the encrypted envelope

**Privacy:** a backup holds real financial data. Never commit one to this repository or paste it anywhere public.

## Where the same data lives

Every copy holds the same plan object (below), or the encrypted envelope around it when a password is set:

| Where | How |
|---|---|
| Backup file (`.json`) | the plan object as JSON, with `fileId` and `savedAt` |
| Page file (`money-timeline-local.html`) | the plan object inside `<script type="application/json" id="mt-data">…</script>` at the end of the page. A page as downloaded from GitHub has no such block until its first save. |
| Docker app | SQLite in the `mt-data` volume; every save is kept as a version (`/api/plan`, `/api/versions`) |
| Online page (hosted) | the host's own database, split into chunks (`plan/meta` and `plan/<rev>-c<n>`) |
| Cloud backup | the same JSON as a backup file (latest, one per weekday, one per month) |
| Browser safety copy | `localStorage` key `money-timeline-draft:<fileId>`, the plan object plus `draftAt` |

Settings that belong to one browser, not to the plan (theme, colour, which widgets show, the date entry style) are in
`localStorage` under `money-timeline-prefs` and are **not** part of the plan or a backup.

## Encrypted backups

With a password, the plan is never stored readable. Instead of the plan object you find:

```json
{
  "app": "money-timeline",
  "encrypted": true,
  "fileId": "f…",
  "savedAt": "2026-11-03T10:00:00.000Z",
  "appVersion": "0.13.0",
  "vault": { "v": 1, "alg": "AES-256-GCM", "slots": [ … ], "iv": "…", "data": "…" }
}
```

`data` is the plan object, encrypted with a random 256-bit key. Each slot holds that key wrapped by the password
(PBKDF2-SHA256, 600,000 rounds) or by the recovery code. Without the password or the recovery code nothing in it can be
read. To look inside, open it in the app (Restore from backup asks for the password) and download an unencrypted backup,
or use `MTVault.open` from `src/vault.js` in Node.

## The plan object

```json
{
  "app": "money-timeline",
  "version": 2,
  "appVersion": "0.13.0",
  "fileId": "f…",
  "savedAt": "2026-11-03T10:00:00.000Z",
  "settings": { … },
  "items": [ … ],
  "scenarios": [ … ],
  "actuals": { "txns": [ … ], "rules": [ … ], "ignore": [ … ] },
  "people": { "contacts": [ … ], "entries": [ … ] },
  "notes": [ … ],
  "banners": [ … ],
  "bookmarks": [ … ],
  "dashboards": [ … ],
  "log": [ … ]
}
```

| Field | Meaning |
|---|---|
| `app` | always `"money-timeline"` |
| `version` | the data format. `2` since scenarios and bank data; `1` was an early online format (settings and items only) |
| `appVersion` | the app version that saved it |
| `fileId` | which plan this is. A page file refuses to save over a file with a different `fileId`. |
| `savedAt` | when it was saved (ISO time). Used to refuse a save over newer changes from another window. |
| `settings` | the main plan's starting point and options (below) |
| `items` | the main plan's items (below) |
| `scenarios` | copies of the plan with their own settings and items |
| `actuals` | imported bank transactions and the rules that categorize them |
| `people` | money between you and other people (the optional People feature) |
| `notes` | quick notes (0.14+) |
| `banners` | your own banners at the top of the page (0.14+) |
| `bookmarks` | days or months you jump back to, shown as chips under the Overview's view bar (0.25+) |
| `dashboards` | your dashboards: charts made with queries (0.16+) |
| `log` | the change history (undo, restore to a point) |

Older files may miss fields; the app fills in defaults. Unknown fields are kept but ignored.

### Conventions

- **Months** are `"YYYY-MM"`, **dates** `"YYYY-MM-DD"`. On screen dates are always day first (21 Oct 2026, 21/10/2026).
- **Amounts** are plain numbers in the plan's currency, positive, with at most two decimals. Whether money goes in or
  out follows from the kind of item (or `dir`), not from the sign. Bank transactions are the exception: there a
  negative amount is money out.
- A **day** (`day`) is a day of the month, 1 to 31. In shorter months it becomes the last day.
- **Ids** are short strings. Everything a demo brings has an id starting with `demo-` (see `demos/README.md`).
- `active: false` keeps an item in the list but leaves it out of every number ("In plan" switched off).

### `settings`

| Field | Default | Meaning |
|---|---|---|
| `startMonth` | this month | the month the plan starts |
| `startDay` | `1` | balances are as of the morning of this day. Items before it in the first month have already happened. |
| `openingCurrent` | `0` | current account on that morning (with `accounts`: the sum of the current accounts) |
| `openingSavings` | `0` | savings on that morning (with `accounts`: the sum of the savings accounts) |
| `accounts` | missing | 0.33 and later, only when you added an account: your accounts, see below |
| `pots` | `{}` | budget pot balances on that morning: `{ "<item id>": amount }` |
| `horizon` | `24` | months to show: 12, 18, 24, 36, 48 or 60 |
| `buffer` | `0` | safety buffer: only a warning line, it changes no number |
| `noDayOut` | `"first"` | money going out without a day of the month counts on the 1st (`"first"`) or on the last day (`"last"`) |
| `currency` | `"EUR"` | ISO code |
| `locale` | `"en-US"` | number format |
| `categories` | | `{ hidden: [names], added: [names], budgets: { name: per month }, icons: { name: emoji }, types: { name: type } }` (an icon you chose; `""` is no icon; categories without one get the app's own or a guess from the name). `types` (0.41 and later): `"fixed"`, `"flexible"` or `"nonmonthly"` for a category whose type you chose; any other value is dropped on load, and a plan without the field loads as before. Categories without a type get one suggested from the plan's items in them (the type with the most money in a year), or from their name. `Loans & debts` is always fixed. |
| `history` | `[]` | check-ins: `{ date, at, planned, plannedCur, plannedSav, plannedPots, plannedTotal, actualCur, actualSav, actualPots, actualTotal, … }` |
| `example` | `false` | `true` while the plan is the demo |

**`accounts`** (0.33 and later): `[{ id, name, type, opening }]`, in your order. `type` is `"current"` or
`"savings"`, `opening` the balance on the morning of the start date. The first account of each type is the main one:
an item without an account uses it, and so do the words `"current"` and `"savings"` that items had before 0.33 (and an
account id that no longer exists). There is always at least one of each type. When the list is there, its balances
win: `openingCurrent` and `openingSavings` are saved as their sums, so a version before 0.33 still gets the right
totals (it shows one current account and one savings account, and drops the list when it saves). A plan without the
field works exactly as before. A check-in sets each account's `opening`.

### `items`

Every item has `id`, `kind` and `name`, and may have `active` (default `true`), `important` (shown in red, changes no
number), `example` (part of the demo or the starter examples) and `updatedAt` (time in ms).

**`income`, `expense` (regular cost), `saving` (transfer to savings)**

| Field | Meaning |
|---|---|
| `amount` | per payment |
| `every` | months between payments: 1, 2, 3, 6 or 12 |
| `payMonths` | instead of `every`: the months it is paid in, `[1..12]` (e.g. municipal taxes Feb to Nov) |
| `start`, `end` | first and last month (`end` empty: ongoing) |
| `day`, `weekend` | day of the month; `weekend`: `"before"` or `"after"` moves a Saturday or Sunday to a working day |
| `growth`, `growthMonth` | yearly increase in %, applied in that month (1–12) every year after the plan start |
| `yearAmounts` | known amounts per year `[{ year, amount }]`; years after the last one grow by `growth` |
| `category` | expense only |
| `account` | 0.33: the id of the account it is paid into (income) or from (expense); missing: the main current account |
| `toAccount` | 0.33, saving only: the account it goes to (missing: the main savings account). A saving's `account` is where it comes from (missing: the main current account). From a current account to a savings account it is set aside; between any other two accounts it only moves money between your accounts and is no money in, out or set aside |
| `pot` | expense only: a budget pot that keeps what isn't spent |
| `spread` | expense only, without a `day`: spread evenly over the days of the month |

Without a `day`: income and savings count on the last day; expenses are spread (`spread: true`) or count on the 1st or
the last day (`settings.noDayOut`).

**`loan`**

| Field | Meaning |
|---|---|
| `mode` | `"balance"` fixed payment (annuity), `"linear"` fixed principal plus interest, `"interest"` interest only, `"until"` fixed payments until `end`, balance unknown |
| `balance`, `rate` | what is still owed, yearly interest in % |
| `payment` | monthly payment (`balance` and `until`) |
| `start`, `end`, `day` | first payment month in this plan, last payment month, day of the month |
| `extraMonthly`, `extraFrom` | extra repayment each month, from that month |
| `extras` | one-off extra repayments `[{ month, amount }]` |
| `excludeDebt` | leave out of debt totals (e.g. a mortgage); its payments still count |
| `balanceFrom` | `"start"` (0.24.0 and later): `balance` is what was owed at the first payment (`start`, which may be before the plan); missing: what is owed at the plan start |
| `original` | the original loan amount, for the progress bar |
| `account` | 0.33: the id of the account the payments come from (and the loan money goes into); missing: the main current account |
| `received` | optional `{ month, day?, amount }` (0.25.0): the loan money comes into the current account on that date; the plan adds it as money in ("<name> (loan paid out)"). Repayments are not changed |

**`debt`** (money you owe, without interest)

| Field | Meaning |
|---|---|
| `amount` | what you still owe; `original`: what it was |
| `plan` | `"lump"` paid in one go, `"split"` in `parts` equal monthly payments, `"custom"` (0.25.0) the payments in `payments`, `"later"` no date yet |
| `month`, `day` | when (the first payment for `split`) |
| `excludeDebt` | leave out of debt totals and the debt chart, like a loan (0.25.3); its payments still count, net worth still counts it |
| `account` | 0.33: the id of the account it is paid from; missing: the main current account |
| `payments` | `custom` only: `[{ month: "YYYY-MM", day?: 1-31, amount }]`, sorted by date. Less than `amount` in total leaves the rest open (like `later`) |

**`once`** (one-time income or spending)

`dir` (`"in"` or `"out"`), `amount`, `month`, `day`, `account` (`"current"`, `"savings"`, `"pot:<item id>"`, or from
0.33 an account's id), `category` (money out only).

A purchase is a `once` item with a `purchase` object. Everything in it is optional; plans without it load unchanged.

| Field | Meaning |
|---|---|
| `store` | where it was bought: a shop or a website (one line, up to 80 characters) |
| `notes` | free text, up to 1,000 characters (serial number, size, what was agreed) |
| `warrantyUntil` | date (`YYYY-MM-DD`) the warranty ends. Shows in the agenda with a reminder 30 days before |
| `returnBy` | last day to return it (`YYYY-MM-DD`). Shows in the agenda with a reminder 3 days before |
| `files` | ids of the receipts (photos or PDFs), at most 20. The files themselves are not in the plan, see below |

`src/engine.js`, `normPurchase()` cleans this when a plan is read: bad dates and ids are dropped, text is cut to size.
The warranty and return reminders are not stored; the agenda makes them from these dates (`purchaseEvents()`).

**`goal`** (savings goal)

`target`, `deadline` (month), `have` (already saved), `monthly` (fixed amount per month instead of what's needed),
`spend` with `category` (the money is spent at the deadline). From 0.33 `account` (the current account it is set aside
from) and `toAccount` (the savings account it is saved in, and spent from); missing: the main ones.
From 0.41 `follow: true`: the goal follows the real balance of its savings account (`toAccount`) instead of `have`.
Several goals in one account share its balance in order of their deadlines, the soonest first, each up to its target;
the balance is the account's balance on the plan start, moved on by bank transactions of that account. Missing or
false: the goal uses `have` as before (`have` is still kept up to date at a check-in, for when you switch it off).

**`asset`** (0.19.0 and later: what you own, for net worth; it changes no balance)

`amount` (what it is worth at the plan start, or in `start` when you get it later), `growth` (change in value per
year in %, may be negative), `assetType` (`home`, `investments`, `pension`, `car`, `other`), `start`, `end`
(months: you have it from, sold in; both optional). Net worth = total balance + assets − all debt, where all debt also
counts loans and debts with `excludeDebt`.

**`event`** (agenda)

`type` (`birthday`, `trip`, `holiday`, `task`, `other`), `start`, `end` (dates), `repeat: "yearly"`, `tentative`,
`task` with `doneOn` (dates done), `remind` (days in advance), `note`. With a cost: `cost`, `costFrom` (account as for
`once`), `costCategory`, and `countCost: false` to show it without counting it.

### `scenarios`

`[{ id, name, color, settings, items }]`: each scenario is a whole plan of its own, with the same `settings` and
`items` as above. `color` is one of `violet`, `orange`, `pink`, `blue`, `amber`.

### `actuals`

**`txns`**, imported bank transactions:
`{ id, date, amount, name, desc, account, type, cat, manual, origAmount, note, tags, splits, reviewed, extra, acct }`.
`amount` is negative for money out. `account` is the other party's account number; `acct` (0.33) the id of your own
account the file was imported for, or that you picked in the transaction window (missing: the main current account).
`cat` is the category; `manual: true` when you chose it yourself instead of a rule. `origAmount` is the bank's amount
when you changed it. `extra` holds the other columns of the bank's CSV.

Since 0.38, all optional (a transaction without them is exactly as before, and loads unchanged):

| Field | Meaning |
|---|---|
| `note` | your own words about it, up to 300 characters |
| `tags` | short labels such as `["vacation", "work expense"]`: lower case, at most 10, each up to 30 characters, no commas or `#` |
| `splits` | parts of the amount in other categories: `[{ amount, cat, note? }]`. Each `amount` has the transaction's sign (negative for money out) and together they are at most the whole amount; what is left keeps `cat`. Every total per category (Bank, Month in review, dashboards) counts the parts; Bills matches the whole amount. |
| `reviewed` | `false` while it waits in To review on the Bank page (every transaction imported since 0.38 starts so); `true` once you looked at it. Missing on transactions from before 0.38: they count as reviewed. |

Checked on load by `normTxn()` in `src/engine.js`: an empty note, tag list or split list is left out, and only
`true` or `false` is kept for `reviewed`.

**`rules`**, which category a transaction gets:
`{ word, field, cat, dir, min, max, tag }`. `field` is where to look for `word` (`any`, `name`, `desc`, `account`,
`type`), `dir` is `"in"` or `"out"`, `min` and `max` limit the amount. `tag` (0.38, optional) is added to the
transactions the rule matches when they are imported, and once to those already there when you add the rule; the
first matching rule gives the category, but every matching rule adds its tag.

**`ignore`** (0.18.0 and later, may be missing): the regular payments you marked as not regular on the Bank page, so
they aren't suggested again. Each is a key like `"out:basic fit"`: the direction (`in` or `out`) and the payee's name
in lower case without numbers or punctuation.

### `people`

`contacts: [{ id, name, note }]` and `entries: [{ id, contact, date, amount, dir, note }]`, where `dir` is `"gave"`
(you gave them money) or `"got"`.

### `notes`

`[{ id, text, at }]`: quick notes, oldest first. `at` is when it was written. A note turned into an item with Add to
plan is removed once the item is saved.

### `banners`

`[{ id, text, tone, pages, on }]`: `tone` is `info`, `good`, `warn` or `crit`; `pages` lists where it shows (`overview`,
`months`, `plan`, `agenda`, `actuals`, `people`, `settings`), empty means every page; `on: false` hides it.

### `bookmarks`

`[{ id, month, day?, label? }]`, at most 50, sorted by date. `month` is `"YYYY-MM"`, `day` (1 to 31) is left out for a
whole month, `label` (up to 40 characters) is left out when the chip should show the date. Checked by `normBookmarks()`
in `src/engine.js`. Bookmarks belong to the whole file, not to a scenario.

### `dashboards`

`[{ id, name, since, until, plan, widgets }]`, in the order of the tabs. `since` and `until` are the time for every
chart that has none of its own (`M`, `M-6`, `START`, `END`, `'2027-01'`; empty: not set); `plan` is the id of the plan
its charts read (`main` or a scenario id; empty: the plan you have open).

`widgets`: `[{ id, title, type, query, text, w, h, thresholds }]`. `type` is `line`, `area`, `bar`, `stacked`, `donut`,
`number`, `table`, `heatmap` or `text`. `query` is the query (`src/query.js`; several queries are separated by `;`), `text`
the note of a `text` widget (simple Markdown). `w` is the width in twelfths (3, 4, 6, 8 or 12), `h` 1 or 2 (tall).
`thresholds` (numbers only): `{ warn, crit, dir: 'below' | 'above' }`. Checked by `normDashboards()` in `src/query.js`.
With no dashboards the page shows a starting one, which is only saved once you change it.

### `log`, the change history

Up to 200 events (and about 400,000 characters; the oldest go first):

```json
{ "id": "…", "at": "2026-11-03T10:00:00.000Z", "text": "Changed the amount of Rent", "label": true, "kind": "undo",
  "ch": [ { "p": "i/abc123", "b": { …before… }, "a": { …after… } } ] }
```

Each change `ch` names a path `p` in the flattened plan, with the value before (`b`) and after (`a`); a missing `b`
means added, a missing `a` removed. Paths:

| Path | What |
|---|---|
| `s/<setting>` | a setting of the main plan |
| `i/<id>` | an item of the main plan |
| `c/<id>` | a scenario (name, colour, order) |
| `c/<id>/s/<setting>`, `c/<id>/i/<item id>` | a scenario's settings and items |
| `t/<id>` | a bank transaction |
| `r` | all bank rules at once |
| `ri` | the regular payments marked as not regular, all at once |
| `pc/<id>`, `pe/<id>` | a person, money with a person |
| `n/<id>`, `b/<id>` | a quick note, a banner |

`kind` is `undo`, `redo` or `restore` for those steps; `label: true` when the text was set by the app.

**The history holds copies of items.** Loading and clearing the demo used to leave a full copy of every demo item in
the history, so it ended up in every backup. **Remove demo data** (Income & costs, Backup) and **Clear examples** take it
out, and Restore from backup can leave it out.

## Receipts (files)

Receipts are kept apart from the plan, so the plan stays small and quick to save. Each file is one record:

```json
{ "id": "r…", "at": "2026-12-17T10:00:00.000Z", "name": "receipt.jpg", "type": "image/jpeg", "size": 81234, "data": "<base64>" }
```

`type` is `image/jpeg` (photos are made at most 1600 pixels on the long side) or `application/pdf` (up to 5 MB). An
`id` is 6 to 64 letters, digits, `-` or `_`.

With a password set, a stored record is encrypted with the plan's key (AES-256-GCM) and holds no name or type:
`{ "id", "at", "encrypted": true, "v": 1, "iv", "data" }`. Inside `data` are 4 bytes giving the length of a small JSON
header (`name`, `type`, `size`), then that header, then the file. Setting or removing the password re-encrypts every file.

| Where | How |
|---|---|
| Browser | IndexedDB database `money-timeline-files`, store `files`, one record per id |
| Docker app | one JSON file per record in `DATA_DIR/files/<id>.json` (`/api/files` lists them, `/api/files/<id>` reads, writes and deletes one) |
| Backup file | a top-level `files` array with the plain records (inside the encrypted envelope when a password is set). Optional: big sets of receipts can be left out when you download a backup |
| Cloud backup | receipts are not included yet |

`src/app/files.js` is the code: `listFiles()` lists every record, `getRecord()` reads one, `putRecord()` writes one.

## Checking a backup by hand

- **Is it encrypted?** `encrypted: true` at the top: open it in the app.
- **What's in it?** Count `items` by `kind`; `settings.startMonth`, `startDay` and `openingCurrent` say where the plan starts.
- **Is there demo data?** Look for ids starting with `demo-`, `"example": true`, `settings.example`, and history
  events with the text "Loaded the demo plan" or "Cleared the examples".
- **Why is a number what it is?** In the app, Ctrl+Shift+click the number (⌘+Shift+click on a Mac): a window lists every
  step behind it.
