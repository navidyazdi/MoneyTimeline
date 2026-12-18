# The phone app: Android and iPhone

Both are the same page as on a computer, with the phone design (everything under 720px wide) and one difference:
**the plan is kept on the phone itself** (the phone's own browser storage, IndexedDB) and is never sent anywhere.
The adapter that does this is `src/hosts/phone-host.js`; `scripts/build.mjs` builds the phone version into `dist/pwa/`.

Because the plan lives only on the phone, download a backup now and then (More, then Backup).
If the app is removed, its plan goes with it. Android's own automatic backup is switched off for the app.

**Google Drive backup** (Settings) keeps a copy in the user's own Google Drive, like WhatsApp's chat backup, and a new
phone can restore it from the welcome screen. The Android app and the iPhone web app use the same backup, so a plan
moves between them. It needs a one-time setup in Google Cloud: see **[Google Drive backup](google-drive-backup.md)**.

Without Google Drive backup, Overview reminds you when your last saved backup is more than a week old. On an iPhone,
**Save a backup** opens the share sheet: **Save to Files**, then **iCloud Drive**, puts it in iCloud.

## Android: the APK

`mobile/` is a [Capacitor](https://capacitorjs.com) project that wraps `dist/pwa` in an Android app
(`mobile/android`, app id `app.moneytimeline.planner`). GitHub Actions builds it (`.github/workflows/release.yml`, job `android`):

- every pull request: the APK as a build artifact (`money-timeline-apk`), kept 7 days;
- every release from `main`: `money-timeline.apk` (and `money-timeline-<version>.apk`) on the GitHub release.

Install: download `money-timeline.apk` on the phone, open it, and allow "install unknown apps" for the browser
or Files app when Android asks. A newer APK installs over the old one and keeps the plan, **as long as both are
signed with the same key**.

### The signing key

Android only installs an update when it is signed with the same key as the app on the phone. The key is a
keystore file kept outside the repository (never commit it). The workflow reads it from four repository secrets:

| Secret | What |
| --- | --- |
| `ANDROID_KEYSTORE_B64` | the keystore file, base64 |
| `ANDROID_KEYSTORE_PASSWORD` | its password |
| `ANDROID_KEY_ALIAS` | the key's name in it |
| `ANDROID_KEY_PASSWORD` | the key's password |

Without them the APK is signed with a throwaway debug key: fine to try, but the next version won't install over it
(you'd have to remove the app, and its plan, first).

### Building it yourself

Needs Node 24, Java 21 and the Android SDK (Android Studio has both).

```bash
node scripts/build.mjs            # builds dist/pwa
cd mobile && npm ci && npx cap sync android
cd android && ./gradlew assembleDebug   # app/build/outputs/apk/debug/app-debug.apk
```

Or open `mobile/android` in Android Studio and press Run. The version comes from the repository's `package.json`
(0.27.0 becomes versionCode 2700), so there's nothing to bump in `mobile/`.

## iPhone: the web app (no App Store, no Apple developer account)

**Address:** <https://money.navidyazdi.com/>

On an iPhone or iPad: open that address in **Safari**, tap **Share** (the square with the arrow), then **Add to Home
Screen**. It gets its own icon, opens full screen like an app, works without a connection (`sw.js` keeps the page) and
keeps the plan in the phone's storage. The host only serves the app's code: it never sees the plan. On Android, Chrome
offers **Install** for the same address (the APK above is the full app, with Google Drive backup that works silently).

The page itself says how: in Safari a banner at the bottom shows the two taps, and Settings keeps them under
**Install as an app**. Add it to the Home Screen **before you start**: the app on the Home Screen keeps its own storage,
apart from Safari's. A plan started in Safari moves over with Download a backup and Restore.

### Hosting it: GitHub Pages (free, set up once)

Every push to `main` builds `dist/pwa` and puts it on GitHub Pages (the `pages` job in
`.github/workflows/release.yml`). It needs one setting:

1. On GitHub, the repository's **Settings**, **Pages**.
2. **Build and deployment**, **Source**: choose **GitHub Actions**.
3. Push to `main` (or re-run the latest workflow). The `pages` job prints the address.

Until that setting is made, the job skips itself and says so in the run's summary.

**The address `money.navidyazdi.com`:** where the DNS of `navidyazdi.com` is managed, a **CNAME** record from `money` to
`navidyazdi.github.io`. Then Settings, Pages, **Custom domain**: `money.navidyazdi.com`, **Save**, and once GitHub has
checked it, tick **Enforce HTTPS**. The old address (`navidyazdi.github.io/MoneyTimeline/`) then sends people there.
A phone keeps a web app's plan per address: a plan in an app added from the old address stays there, so move it with
a backup (Download a backup there, Restore it in the new one).

Google Drive backup on the web uses the web client ID in the `pages` job (`GOOGLE_WEB_CLIENT_ID`; a repository variable
with that name overrides it): see [Google Drive backup](google-drive-backup.md#the-web-client-iphone-web-app). Without
one the web app works, with file backups only.

### Another host

`dist/pwa` is a plain static site and works on any HTTPS host, also under a sub-path. On Cloudflare Pages: connect
the repository with build command `node scripts/build.mjs`, output directory `dist/pwa`, and environment variables
`NODE_VERSION` = `24` and (for Google Drive) `GOOGLE_WEB_CLIENT_ID`. `dist/pwa/_headers` tells Cloudflare and Netlify
to always check for a new version of the page and the service worker.

After an update, close the app on the iPhone and open it again to get the new version.

Good to know on iPhone: Safari can clear a web site's storage when it isn't used for weeks, but not the storage of
a web app added to the Home Screen. Still: keep a backup (Google Drive, or iCloud Drive through Files).

## Privacy, and publishing on Google Play

The privacy policy is `src/pwa/privacy.html`; the build copies it to `dist/pwa/privacy.html`, so its address is
<https://money.navidyazdi.com/privacy.html>. Use that address for the Play listing.
About in the app has the same points in short (the Privacy card) and the "not financial advice" line.

What the app does, for the Play Console's forms:
- **Data safety:** no data collected, no data shared. The plan stays on the phone (Android's backup is off:
  `allowBackup="false"`). Cloud backup and Google Drive backup, when someone turns them on, go from the phone straight
  to their own account; the Google account's email is only shown in the app, on the phone.
- **Nothing from other servers:** the font (Inter, `src/fonts/`) is built into the page, the demo plans are in
  `demos/library.json` next to it, and the phone app never checks GitHub for updates.
- **Permissions:** only internet access, used only by cloud backup. Google sign-in (for Google Drive backup) goes
  through Google Play services and asks only for the `drive.appdata` scope (the app's own hidden folder in Drive).
- **Financial features declaration:** a personal budgeting tool; no loans, payments, trading or banking services.

**If data is ever stored on our side** (syncing between devices through our own server): it must be optional and
end-to-end encrypted. The phone makes a random recovery phrase, derives the sync ID and the encryption key from it,
and encrypts the plan (AES-256-GCM, as `src/vault.js` does) before anything is sent. The server only stores what it
can't read, and no email address or account is needed. Update `src/pwa/privacy.html` and the Privacy card in
`src/app/about.js` before such a feature ships.

### Publishing on Google Play, step by step

Every release from `main` also puts `money-timeline-<version>.aab` (an Android App Bundle, the file Play wants) on the
GitHub release, signed with the same key as the APK. In Play that key is the **upload key**.

1. **Developer account:** <https://play.google.com/console/signup>, a personal account, the one-time fee, and Google's
   identity check (an ID, and a phone with the Play Console app). It can take a few days.
2. **Create app:** name *Money Timeline*, default language English, **App**, **Free**, accept the declarations.
3. **App content** (Policy, App content), with the answers above: privacy policy
   <https://money.navidyazdi.com/privacy.html>, ads: none, app access: everything works without signing in, content
   rating questionnaire (a finance tool, nothing to declare), target audience 18+, data safety: nothing collected or
   shared, financial features: personal budgeting only, government app: no.
4. **Store listing:** short description, full description, the icon (`src/pwa/icon-512.png`), a 1024×500 feature
   graphic and at least two phone screenshots (the demo plan, never a real one).
5. **Testing, Closed testing:** make a track, add testers by email (a Google Group works), upload the `.aab` from the
   latest GitHub release, roll it out. When Play asks about signing, choose **Use Play App Signing** (the default).
   New personal accounts must run a closed test with **at least 12 testers for 14 days in a row** before they can apply
   for production; the testers install through the opt-in link that Play shows.
6. **Google Drive backup from Play:** Play re-signs the app with its own key, so Google sign-in needs a second Android
   client: [Google Drive backup, Google Play](google-drive-backup.md#google-play).
7. **Production:** after the 14 days, **Apply for production** on the Dashboard, answer the questions about the test,
   then make a production release with the same `.aab` (or a newer one) and send it for review.

Each new version: upload the `.aab` of that release to the track (the version code comes from `package.json`, so it
is always higher). The APK on GitHub keeps working next to Play, but the two can't update each other: Android sees two
different signing keys, so someone switching moves the plan with a backup.
