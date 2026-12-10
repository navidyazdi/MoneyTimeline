# Demo plans

`library.json` holds the demo plans of Money Timeline. They are made-up numbers, realistic for the Netherlands in
2026, and never anyone's real data. The demo wizard (Edit plan → Backup → Load a demo plan, or "Show a demo plan" on
an empty plan) asks a few questions and builds a whole plan from the blocks that fit the answers.

## Where the app gets it

1. Next to the page: `demos/library.json` on the same address. The Docker app serves it (`server/server.mjs`), and it
   is published with the online page.
2. From GitHub: `https://raw.githubusercontent.com/navidyazdi/MoneyTimeline/main/demos/library.json`. This works once the
   repository is public.
3. Neither works (a page file opened offline, or while the repository is private): the wizard offers the classic
   demo, which is built into the page (`src/demo.js`).

`scripts/build.mjs` checks the file and copies it to `dist/demos/library.json`.

## Format

```json
{
  "format": 1,
  "questions": [ { "id": "work", "title": "…?", "when": { … }, "options": [ { "value": "employee", "label": "…", "hint": "…", "when": { … } } ] } ],
  "blocks": [ { "id": "work-employee", "about": "…", "when": { "work": ["employee"] }, "opening": { "current": 2100, "savings": 9000 }, "items": [ … ] } ]
}
```

- **`questions`** are asked one after another. A question or an option with `when` only shows when the earlier
  answers fit: `{ "household": ["couple", "family"] }` means "only when the household is a couple or a family".
- **`blocks`** are added to the plan when their `when` fits (no `when`: always). `opening` adds to the starting
  balances of the current account and savings.
- **Items** are plan items exactly as in a backup (see `docs/backup-format.md`), with three extras:
  - an amount (or any field) can depend on an answer: `{ "by": "household", "single": 330, "couple": 560 }`,
    with `"default"` for answers not listed;
  - `"times": "kids"` multiplies `amount`, `cost` and `target` by that answer (a number);
  - dates are relative to the day the demo is loaded: `"M+3"` is the month three months from now (`YYYY-MM`),
    `"M+3/15"` the 15th of that month, `"M-1"` last month, `"M"` this month.
- Ids are made by the app: `demo-<block id>-<number>`, and every item gets `example: true`. That is how Clear
  examples and Remove demo data find them.

## Translations

`translations.nl` maps every question, answer, hint and item name to Dutch (the question titles also as
`"<title without ?>: {}"` for the summary). When the page is in Dutch, the wizard asks in Dutch and the names of the
loaded demo are stored in Dutch; categories stay in English (the app shows them translated). A unit test
(`test/unit/i18n.test.js`) fails when a text has no translation.

## Adding a demo

Add a block (and if needed a question or an option) and run the unit tests: `test/unit/engine.test.js` builds every
combination of answers and checks that each one is a complete plan with valid dates and numbers.
