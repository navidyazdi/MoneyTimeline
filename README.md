# Money Timeline

Personal money planner: see month by month what comes in, what goes out and what you'll have.

## Download

The newest version, always:

| What | Download |
|---|---|
| **Android app** | [money-timeline.apk](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline.apk) |
| **The app as one HTML file** (any computer, any browser) | [money-timeline.html](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline.html) |
| **A demo with a made-up family's plan** | [money-timeline-demo.html](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline-demo.html) |

All versions and what changed in each: [Releases](https://github.com/navidyazdi/MoneyTimeline/releases).

- **Android:** open the APK on the phone and allow installing from your browser when Android asks. A newer APK installs
  over the old one and keeps your plan.
- **iPhone:** a web app you add to the Home Screen from Safari, once it is on a web host. See
  [docs/phone-app.md](docs/phone-app.md).
- Money Timeline collects no data: your plan stays on your device. See the [privacy policy](src/pwa/privacy.html).

## Ways to run it

All of them use the same app and the same calculation engine.

- **Single HTML file** (`money-timeline-local.html`): open it in a browser; nothing needs to be installed.
  - Download the newest version: https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline.html. It holds an empty plan: to bring yours, open it, then Edit plan → Backup → Restore from backup and choose your old page file.
  - Chrome and Edge save into the file itself. Other browsers keep changes in the browser; use Download backup there.
  - Cloud backup (Settings): a synced folder (OneDrive, Google Drive, Dropbox, iCloud Drive), Dropbox, or your own cloud (WebDAV).
- **Docker** (http://localhost:8080): the plan is kept in SQLite and every save is kept as a version.
  - With `MT_BACKUP_DIR` set, a JSON copy of the plan goes to that folder after every change.
  - The server only answers on this computer. Set `ALLOWED_HOSTS` to allow other names.
- **Phone** (Android app, iPhone web app): the plan is kept on the phone itself. See [docs/phone-app.md](docs/phone-app.md).
- **Online**: a hosted copy of the page that keeps the plan in the host's own storage. Its storage adapter isn't part of this repository.

## Encryption

Settings, Password and encryption: with a password the plan is encrypted with AES-256-GCM wherever it is stored:
in the page file, in the browser, on the server, in downloaded backups and in the cloud.

- The key comes from the password with PBKDF2-SHA256, 600,000 rounds. A recovery code (160 random bits) is the only other way in.
- Forget both and nobody can open the plan. Keep the recovery code away from this computer, for example in a password manager.
- After turning it on, the Docker app offers to remove the unencrypted versions and daily backup files from before.

## Cloud backup

The page file backs up from the browser (while it is open): a synced folder, Dropbox, or WebDAV (your server has to allow CORS).
The Docker app can send a copy of your plan to your cloud after every change, like WhatsApp does.
It waits until you stop changing things for a moment (30 seconds by default, you can change it), then sends three files:
the latest copy, one for each weekday and one for each month. A locked (encrypted) plan is sent locked.
If a backup fails, it is tried again a minute later. You can add more than one destination.

What each destination needs:

- **Dropbox:** make an app at dropbox.com/developers with "Scoped access" and "App folder".
  - In Permissions, tick `files.content.write` and `files.content.read`.
  - In Settings, add the redirect URI `http://localhost:8080/oauth/callback`. Paste the App key into Money Timeline and press Connect.
  - The files go to `Apps/<your app name>` in your Dropbox.
- **Google Drive:** in the Google Cloud console, make a project and turn on the Google Drive API.
  - Make an OAuth client of type "Desktop app". Paste its client ID and client secret, then press Connect.
  - Set the consent screen to "In production". In "Testing", Google ends the connection after 7 days.
  - The files go to a "Money Timeline" folder. The app can only see files it made.
- **OneDrive:** in the Azure portal, App registrations, add an app for "personal Microsoft accounts" (or any account).
  - Add the platform "Mobile and desktop applications" with the redirect URI `http://localhost:8080/oauth/callback`.
  - Paste the Application (client) ID and press Connect. The files go to `Apps/<your app name>` in your OneDrive.
- **Personal cloud (WebDAV):** Nextcloud, ownCloud, Synology, Koofr and others. Give the address of a folder, your user name and an app password.
  - Nextcloud and ownCloud: `https://your.cloud/remote.php/dav/files/<user>/Money%20Timeline/`
  - Synology (WebDAV Server package): `https://your-nas:5006/home/Money%20Timeline/`
- **SFTP:** a server you reach with SSH, with a password or a private key without a passphrase.
  - The first connection remembers the server's key in `known_hosts` in the data folder. A changed key is refused.
- **FTP / FTPS:** choose explicit or implicit TLS when the server has it. Plain FTP is not encrypted: use it only at home.
- **iCloud Drive:** there is no way in for other apps. Set `MT_BACKUP_DIR` to a folder in your iCloud Drive
  (on Windows with the iCloud app, for example `C:/Users/you/iCloudDrive/MoneyTimeline`). The backup folder works as before.

If you open the app under another name than `localhost:8080`, register that redirect URI instead.
Passwords and keys stay in the database on your computer. The app never shows them again.

## Set up on a new computer

Your plan data is not in this repository. It lives only in your `money-timeline-local.html`.

1. Make a folder, for example `D:\Financial Model`. Clone this repository into it as `app`:
   `git clone https://github.com/<you>/pennymoney.git app`
2. Copy your `money-timeline-local.html` from the old computer (USB stick, OneDrive) into that folder, next to `app`, not inside it.
3. Install Docker Desktop. Then, in `app`: `docker compose up -d --build app` and open http://localhost:8080.
4. To build, test and release, use the commands under Commands below.

## Layout

- `src/engine.js`: all calculations as pure functions. This includes:
  - the projection, loans, check-ins and payoff progress;
  - the change history (event log), the bank CSV formats and rules, and the People ledger.
- `src/app.html`: the page's markup. Its styles are in `src/app.css`, its code in `src/app/*.js` (one file per part of the app: `overview.js`, `editor.js`, `bank.js`…). `scripts/build.mjs` puts all of it, plus `engine.js`, `vault.js`, `cloud.js` and `demo.js`, into one HTML file.
- `src/query.js`: the query language behind Dashboards (charts you make yourself, like New Relic's NRQL).
- `src/vault.js`: encryption with a password and a recovery code (WebCrypto: AES-256-GCM, PBKDF2).
- `src/demo.js`: a demo plan for a made-up family.
- `src/hosts/phone-host.js`: storage for the phone app (the plan stays on the phone).
- `src/cloud.js`: the cloud backup destinations (WebDAV, Dropbox, Google Drive, OneDrive), shared by the page and the server.
- `server/server.mjs`: serves the app with SQLite storage, versions and the backup folder.
- `server/sync.mjs`: the cloud backup (when it runs, the destinations and their API); `server/ftp.mjs` and `server/sftp.mjs` for FTP and SFTP.
- `scripts/build.mjs`: builds:
  - `dist/money-timeline.html`
  - `dist/money-timeline-demo.html`
  - `dist/pwa/`: the phone app (the Android app and the iPhone web app)
- `scripts/install-local.mjs <file>`: puts a new build into a page file. It keeps the plan inside and saves a backup next to it.
- `.github/workflows/release.yml`: on every push to `main`, builds and tests, then puts `money-timeline.html` and `money-timeline-demo.html` on the GitHub release `v<version>` (text from `scripts/release-notes.mjs`). Pull requests only build and test.
- Tests: every bug that is found gets a test.
  - `test/unit`: the engine, including an independent reference model, the bank formats, the change history, People, the vault and the cloud providers.
  - `test/integration`: the server.
  - `test/e2e`: the page in a real browser, with Playwright.

## Commands

You need Docker. Node is not needed on your machine.

```bash
docker compose up -d --build
```

The command above starts the app on http://localhost:8080. On the very first start, it imports the plan from `../money-timeline-local.html`. Building the image runs the unit and integration tests, and the build stops if one fails.

```bash
docker compose --profile test run --rm --build e2e
```

The command above runs the end-to-end tests against a fresh server.

```bash
docker run --rm -v "D:/Financial Model:/w" -w /w/app node:24-alpine sh -c "node scripts/build.mjs && node scripts/install-local.mjs ../money-timeline-local.html"
```

The command above updates the local page file.

## License

MIT © 2026 Navid Yazdi. See [LICENSE](LICENSE).
