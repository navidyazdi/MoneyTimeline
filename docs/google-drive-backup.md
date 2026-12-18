# Google Drive backup: the Android app and the iPhone web app

The Android app and the web app (on an iPhone: [the web app](phone-app.md#iphone-the-web-app-no-app-store-no-apple-developer-account)) can back up the plan to the user's own Google Drive, the way WhatsApp backs up chats:

- **Settings, Google Drive backup:** Sign in with Google, Back up now, how often (Daily, Weekly, Monthly or
  Only when I tap "Back up now"), the last backup's time and size, Restore and Sign out.
- **Automatic backups** happen when the app is opened or left (sent to the background) and the last backup is older
  than the chosen interval. The app is a web page inside Android, so it can't back up while it is closed; the card
  says so.
- **What is stored:** the latest plan, one copy per weekday (the last 7 days) and one per month (the last 12), in
  Drive's hidden **app folder**, plus each receipt (Purchases) as its own file, sent once. Only Money Timeline can open
  that folder; the user doesn't see it in Drive. With a password, the plan and the receipts are uploaded encrypted.
  Receipts are never deleted from Drive by the app, because an older day's or month's copy may still need them.
- **A new phone or a fresh install:** the welcome screen offers "Restore from Google Drive".

Nothing goes through a server of ours: the phone talks to Google directly. Both apps use the same Google Cloud project
and so the same hidden folder: a backup made on Android restores on an iPhone and the other way round.

The Android app has no client ID or secret in the code. Google recognises it by its **package name** and the **SHA-1
fingerprint of the key it is signed with**, which you register once in your own Google Cloud project. The web app
needs a **web client** in the same project ([below](#the-web-client-iphone-web-app)); its client ID is public by
design (it is in the page) and there is no secret. Until you do, "Sign in with Google" shows *"Google doesn't recognise
this copy of the app"*.

This takes about 15 minutes. You need the Google account that should own the project (see the next part about which
email address people see), and the SHA-1 fingerprint of the release key (step 4: GitHub prints it for you).

## Which email address people see

When someone signs in, Google's screen shows the app's name, and a click on it shows the **user support email**. Google
lets you pick one of these as the support email:

- the address of the Google account you are signed in with, or
- a **Google Group** that you manage, for example a group in Google Workspace or a free `googlegroups.com` group
  (make it at [groups.google.com](https://groups.google.com) and add your account as owner; mail to the group reaches you).

To show `moneytimeline@navidyazdi.com` and not your personal address, any of these works:

- That address is a Google Group you manage (for example in Google Workspace for `navidyazdi.com`): pick it.
- Make a Google account **with that address**: on [accounts.google.com/signup](https://accounts.google.com/signup)
  choose **Use your existing email** and confirm the code Google sends there (no Gmail address is made). Do the steps
  below signed in with that account, or add it to the project (IAM, **Grant access**, role Owner) and pick it while
  signed in with it.
- Or pick a `googlegroups.com` group you made for the app.

The **developer contact email** (step 3) is only for messages from Google to you: people signing in never see it.
Neither do they see the project owner's address.

## 1. Make a Google Cloud project

1. Open [console.cloud.google.com](https://console.cloud.google.com) and sign in.
2. At the top, click the project list, then **New project**. Name: `Money Timeline`. Click **Create** and wait until it
   is selected at the top.

## 2. Turn on the Google Drive API

1. Menu (☰), **APIs & Services**, **Library**.
2. Search for **Google Drive API**, open it and click **Enable**.

Without this, a backup fails with *"The Google Drive API isn't turned on for this app yet"*.

## 3. The consent screen (what people see when they sign in)

Menu, **Google Auth Platform** (in older consoles: APIs & Services, **OAuth consent screen**). Click **Get started**.

1. **App information:** App name `Money Timeline`, User support email `moneytimeline@navidyazdi.com`.
   (The list offers the signed-in account's address and the Google Groups you manage: see "Which email address
   people see".)
2. **Audience:** **External** (anyone with a Google account, not only your organisation).
3. **Contact information:** `moneytimeline@navidyazdi.com`.
4. Agree to the user data policy, then **Create**.

Then:

- **Branding:** optionally the app's home page (`https://navidyazdi.github.io/MoneyTimeline/`) and the privacy policy
  link (`https://navidyazdi.github.io/MoneyTimeline/privacy.html`, see [the phone app](phone-app.md#privacy-and-publishing-on-google-play)).
  Leave the logo empty unless you want it: a logo makes Google check the branding first.
- **Data access**, **Add or remove scopes:** type `drive.appdata` in the filter and tick
  **`.../auth/drive.appdata`** ("See, create, and delete its own configuration data in your Google Drive").
  Click **Update**, then **Save**. This is the only permission the app asks for. Google lists it as a
  non-sensitive scope, so it needs no security review.

### Testing first, then publishing

A new app starts in **Testing**:

- Only the people on its list of **test users** can sign in. Go to **Audience**, **Test users**, **Add users** and add
  the Gmail addresses that may try it (up to 100). Anyone else sees "Access blocked".
- Google ends a test user's access after **7 days**. The app then shows "Money Timeline no longer has access to your
  Google Drive. Sign in again"; one tap on **Sign in again** fixes it.
- Test users see a "Google hasn't verified this app" screen once; they tap **Continue**.

When it works, go to **Audience** and click **Publish app** (status **In production**). Then anyone with a Google
account can use it and access no longer ends after 7 days. Because the app only asks for the non-sensitive
`drive.appdata` permission, publishing needs no review from Google (unless you added a logo: then Google verifies the
app's name and logo first, which takes a few days).

## 4. The Android client (package name + SHA-1)

### Find the SHA-1 of the release key

**The easy way: GitHub prints it.** Open the repository on GitHub, **Actions**, the newest **Release** run, and scroll
down to its summary: the `android` job writes *"Signing key SHA-1 (for Google sign-in): `1A:2B:3C:…`"* (20 pairs).
It comes from the key in the `ANDROID_*` secrets, so it is exactly the key the APKs are signed with. A SHA-1
fingerprint isn't a secret: it only identifies the key, it can't sign anything.

**Or on your own computer**, with the keystore file. `keytool` comes with Java; if your terminal says
`Command 'keytool' not found`, either install Java (Ubuntu/Debian: `sudo apt install openjdk-21-jre-headless`; macOS
with Homebrew: `brew install openjdk`) or use the one inside Android Studio:

- Windows: `"C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe"`
- macOS: `"/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/keytool"`
- Linux: `<where you unpacked Android Studio>/jbr/bin/keytool`

```bash
keytool -list -v -keystore release.jks -alias <key alias>
```

Use the keystore file and key alias from the `ANDROID_KEYSTORE_B64` and `ANDROID_KEY_ALIAS` secrets. If you only have
the base64 text, turn it back into the file first: `base64 -d keystore.txt > release.jks` (on Windows PowerShell:
`[IO.File]::WriteAllBytes("release.jks", [Convert]::FromBase64String((Get-Content keystore.txt -Raw)))`).
It asks for the keystore password, then prints the certificate. Copy the line that starts with **`SHA1:`**, like
`SHA1: 1A:2B:3C:…` (20 pairs).

Without Java, `openssl` works too (most keystores made since 2017 are PKCS12):
`openssl pkcs12 -in release.jks -nokeys | openssl x509 -noout -fingerprint -sha1`

### Make the client

1. **Google Auth Platform**, **Clients**, **Create client**.
2. Application type: **Android**.
3. Name: `Money Timeline Android`.
4. Package name: **`app.moneytimeline.planner`**
5. SHA-1 certificate fingerprint: the SHA-1 from above.
6. **Create.** There is no client ID to copy anywhere: the app finds it by itself. It can take from a few minutes up
   to a few hours before Google knows the new client.

The APKs from GitHub (each release, and the test build of a pull request) are signed with this release key, so they
can all sign in.

### Google Play

If you ever publish on Google Play with **Play App Signing**, Google re-signs the app with its own key. Make a second
Android client with the same package name and the SHA-1 from Play Console, **Test and release**, **App integrity**,
**App signing key certificate**. Keep the first one for the APKs from GitHub.

### A debug build (Android Studio, `./gradlew assembleDebug`)

A debug build is signed with your computer's own debug key, so it needs its own Android client too (same package name,
another SHA-1). Its SHA-1:

```bash
keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android -keypass android
```

(On Windows the keystore is `%USERPROFILE%\.android\debug.keystore`.) Every computer has its own debug key: add a
client for each computer you build on. A test build made without the signing secrets (for example from a fork) has
a throwaway key and can't sign in; that is expected.

## The web client (iPhone web app)

The web app signs in the way Google's guide for client-side web apps describes: the page goes to Google, the user
allows access, and Google sends the page back with an access token for `drive.appdata` that lasts an hour. Going
there and back works in an iPhone Home Screen app, where pop-up windows don't. The token is kept only for that session
(`sessionStorage`), never on the phone's disk.

1. **Google Auth Platform**, **Clients**, **Create client**, in the **same project** as the Android client.
2. Application type: **Web application**. Name: `Money Timeline web`.
3. **Authorized JavaScript origins:** `https://navidyazdi.github.io`
4. **Authorized redirect URIs:** `https://navidyazdi.github.io/MoneyTimeline/` (with the slash at the end). Add
   `https://navidyazdi.github.io/moneytimeline/` too, for someone who typed the address in small letters.
5. **Create**, and copy the **Client ID** (`….apps.googleusercontent.com`). There is no secret to keep.
6. Put the client ID in `.github/workflows/release.yml` (the `pages` job, `GOOGLE_WEB_CLIENT_ID`), or set a repository
   variable with that name (Settings, Secrets and variables, Actions, Variables), which takes its place. It is not a
   secret: it ends up in the page. Money Timeline's own client ID is in the workflow already.
7. Push to `main` or re-run the latest workflow: the `pages` job builds the web app with it. `scripts/build.mjs`
   reads `GOOGLE_WEB_CLIENT_ID` and refuses anything that isn't a Google client ID.

Without the variable the web app has no Google Drive card, and Overview reminds people to save a backup file instead.

On another host, use its address in steps 3 and 4. If Google won't accept `github.io` for a published app (it may
ask you to verify the domain in Search Console), put the web app on a subdomain of your own, such as
`app.navidyazdi.com` (GitHub Pages, **Custom domain**), and use that.

## What users see

1. **Settings, Google Drive backup, Sign in with Google.** Android shows Google's account chooser (when there is more
   than one account on the phone), then *"Money Timeline wants to access your Google Account: See, create, and
   delete its own configuration data in your Google Drive"* with **Allow**.
2. The card shows the account and backs up straight away. If that Google account already has a backup, the app asks
   whether to restore it or keep the phone's plan.
3. From then on: a backup when they open or leave the app and the last one is older than they chose. **Back up now**
   does one at once.
4. **Restore** lists the copies that are there (the latest, each of the last 7 days, each of the last 12 months) with
   their time and size, and replaces the plan after asking (it can be undone in Change history).
5. **Sign out** stops the backups and removes the app's access to their Drive. The backups stay; they can delete
   them in Google Drive, **Settings**, **Manage apps**, Money Timeline, **Delete hidden app data**. The backups count
   toward their Google storage.

It needs Google Play services on the phone (all phones with the Play Store have it). Without it the card says so,
and **Download a backup** still works.

**In the web app** the steps are the same, on Google's own page in Safari or Chrome. Google's access lasts about an
hour: automatic backups happen while it lasts, and when a backup is due after that, Overview shows **Time for a
backup** with **Back up now**. One tap goes to Google (the same account, usually no questions) and the backup is made
when the page comes back. Restore and Sign in from the welcome screen go there and back the same way.

## When something doesn't work

| The app says | What to check |
| --- | --- |
| Google doesn't recognise this copy of the app | The Android client's package name and SHA-1 (step 4), or wait an hour after making it. A debug build needs its own client. |
| The Google Drive API isn't turned on for this app yet | Step 2, in the same project as the client. |
| Access blocked (on Google's screen) | While in Testing: add the account as a test user, or publish the app. |
| Money Timeline no longer has access to your Google Drive. Sign in again | Access was removed in the Google account, or (in Testing) 7 days passed. Tap Sign in again. |
| Web app: Error 400 redirect_uri_mismatch (on Google's screen) | The address the app was opened at isn't in the web client's redirect URIs (step 4 of the web client), letter for letter, with the slash at the end. |
| Web app: Google sign-in didn't work. Try again | The page came back without the answer it asked for (an old tab, or another site's link). Tap Sign in with Google again. |
| Google Play services is missing or out of date | The phone has no Play Store (some Huawei phones, for example). Use Download a backup. |

## For developers

- Native: `mobile/android/app/src/main/java/app/moneytimeline/planner/GoogleDrivePlugin.java` (registered in
  `MainActivity`), with `com.google.android.gms:play-services-auth` (version in `mobile/android/variables.gradle`).
  It uses Google Identity Services' `AuthorizationClient` for the `drive.appdata` scope and gives the page a
  short-lived access token; silently once allowed.
- Page: the Drive calls are `MTCloud.appdata` in `src/cloud.js` (unit tests in `test/unit/cloud.test.js`); the card,
  automatic backups and restore are `src/app/gdrive-ui.js`; the e2e tests (`test/e2e/drive-backup.spec.js`, and
  `test/e2e/web-app.spec.js` for the web app) fake the plugin, Google's sign-in page and Drive's API.
- Web: the sign-in is `google` in `src/hosts/phone-host.js` (the same calls as the plugin, plus `cameBack()`).
