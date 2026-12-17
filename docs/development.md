# Development

You need Docker. Node is not needed on your machine.

## Ways it runs

All of them use the same app and the same calculation engine.

- **Single HTML file:** open it in a browser; nothing needs to be installed.
  - A new download holds an empty plan: to bring yours, open it, then Income & costs → Backup → Restore from backup and choose your old page file.
  - Chrome and Edge save into the file itself. Other browsers keep changes in the browser; use Download backup there.
- **Docker** (http://localhost:8080): the plan is kept in SQLite and every save is kept as a version.
  - On the very first start it takes the plan from `seed/plan.html` (a page file or backup), if there is one.
    `MT_SEED_DIR` and `MT_SEED_FILE` point it somewhere else.
  - The server only answers on this computer. Set `ALLOWED_HOSTS` to allow other names.
- **Phone** (the Android app, and the iPhone web app later): the plan is kept on the phone itself. See [phone-app.md](phone-app.md).

## Commands

```bash
docker compose up -d --build
```

Starts the app on http://localhost:8080. Building the image runs the unit and integration tests, and the build stops if one fails.

```bash
docker compose --profile test run --rm --build e2e
```

Runs the end-to-end tests against a fresh server.

```bash
docker run --rm -v "$PWD:/a" -w /a node:24-alpine sh -c "node scripts/build.mjs && node scripts/install-local.mjs path/to/your-page.html"
```

Builds, and puts the new version into your own page file. It keeps the plan inside and saves a backup next to it.

## Layout

- `src/engine.js`: all calculations as pure functions: the projection, loans, check-ins and payoff progress, the change
  history, the bank CSV formats and rules, and the People ledger.
- `src/app.html`: the page's markup. Its styles are in `src/app.css`, its code in `src/app/*.js` (one file per part of
  the app). `scripts/build.mjs` puts all of it, plus `engine.js`, `vault.js`, `cloud.js` and `demo.js`, into one HTML file.
- `src/query.js`: the query language behind Dashboards.
- `src/vault.js`: encryption with a password and a recovery code (WebCrypto: AES-256-GCM, PBKDF2).
- `src/demo.js`: a demo plan for a made-up family.
- `src/hosts/phone-host.js`: storage for the phone app (the plan stays on the phone).
- `src/cloud.js`: the cloud backup destinations, shared by the page and the server.
- `server/server.mjs`: serves the app with SQLite storage, versions and the backup folder.
- `server/sync.mjs`: the cloud backup; `server/ftp.mjs` and `server/sftp.mjs` for FTP and SFTP.
- `scripts/build.mjs`: builds `dist/money-timeline.html`, `dist/money-timeline-demo.html` and `dist/pwa/` (the phone app).
- `.github/workflows/release.yml`: on every push to `main`, builds and tests, then makes the GitHub release
  `v<version>` with the HTML files and the Android app. Pull requests only build and test.
- `docs/backup-format.md`: the plan data and the backup file, field by field.

## Tests

Every bug that is found gets a test.

- `test/unit`: the engine (with an independent reference model), the bank formats, the change history, People, the
  vault and the cloud providers.
- `test/integration`: the server.
- `test/e2e`: the page in a real browser, with Playwright.
