# The phone app: Android and iPhone

Both are the same page as on a computer, with the phone design (everything under 720px wide) and one difference:
**the plan is kept on the phone itself** (the phone's own browser storage, IndexedDB) and is never sent anywhere.
The adapter that does this is `src/hosts/phone-host.js`; `scripts/build.mjs` builds the phone version into `dist/pwa/`.

Because the plan lives only on the phone, download a backup now and then (More, then Backup).
If the app is removed, its plan goes with it. Android's own automatic backup is switched off for the app.

In the Android app, **Google Drive backup** (Settings) keeps a copy in the user's own Google Drive, like WhatsApp's chat
backup, and a new phone can restore it from the welcome screen. It needs a one-time setup in Google Cloud (an Android
sign-in client for the app's package name and signing key): see **[Google Drive backup](google-drive-backup.md)**.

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

`dist/pwa` is a plain static site. Put it on any static host with HTTPS, open it in Safari on the iPhone, tap
Share, then **Add to Home Screen**. It opens full screen like an app, works offline (`sw.js` keeps the page) and
keeps the plan in the phone's storage. The host only serves the app's code: it never sees the plan.

### Cloudflare Pages (free)

1. Make a free Cloudflare account and go to Workers & Pages, Create, Pages.
2. Either connect the GitHub repository (Cloudflare asks for access to it; a private repository is fine) with:
   - Build command: `node scripts/build.mjs`
   - Build output directory: `dist/pwa`
   - Environment variable `NODE_VERSION` = `24`

   Every push to `main` then updates the site by itself.
3. Or upload it by hand (Direct Upload): build on your computer and drag the `dist/pwa` folder in, or
   `npx wrangler pages deploy dist/pwa --project-name money-timeline`.

`dist/pwa/_headers` tells Cloudflare (and Netlify) to always check for a new version of the page and the service worker.
After an update, close the app on the iPhone and open it again to get the new version.

Good to know on iPhone: Safari can clear a web site's storage when it isn't used for weeks, but not the storage of
a web app added to the Home Screen. Still: download a backup now and then.

## Privacy, and publishing on Google Play

The privacy policy is `src/pwa/privacy.html`; the build copies it to `dist/pwa/privacy.html`, so once the web app is on
Cloudflare Pages its address is `https://<your-site>.pages.dev/privacy.html`. Use that address for the Play listing.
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
