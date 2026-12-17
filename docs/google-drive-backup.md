# Google Drive backup in the Android app

The Android app can back up the plan to the user's own Google Drive, the way WhatsApp backs up chats:

- **Settings, Google Drive backup:** Sign in with Google, Back up now, how often (Daily, Weekly, Monthly or
  Only when I tap "Back up now"), the last backup's time and size, Restore and Sign out.
- **Automatic backups** happen when the app is opened or left (sent to the background) and the last backup is older
  than the chosen interval. The app is a web page inside Android, so it can't back up while it is closed; the card
  says so.
- **What is stored:** the latest plan, one copy per weekday (the last 7 days) and one per month (the last 12), in
  Drive's hidden **app folder**. Only Money Timeline can open that folder; the user doesn't see it in Drive. A plan with
  a password is uploaded encrypted, like every other backup.
- **A new phone or a fresh install:** the welcome screen offers "Restore from Google Drive".

Nothing goes through a server of ours: the phone talks to Google directly. There is no client ID or secret in the code.
Google recognises the app by its **package name** and the **SHA-1 fingerprint of the key it is signed with**, which you
register once in your own Google Cloud project. Until you do, "Sign in with Google" shows *"Google doesn't recognise
this copy of the app"*.

This takes about 15 minutes. You need the Google account that should own the project, and the release keystore (the
file behind the `ANDROID_KEYSTORE_B64` secret, see [the phone app](phone-app.md#the-signing-key)).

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
   (The support email has to be an address of your Google account or a Google group you manage; add it to the
   account first if the list doesn't offer it.)
2. **Audience:** **External** (anyone with a Google account, not only your organisation).
3. **Contact information:** `moneytimeline@navidyazdi.com`.
4. Agree to the user data policy, then **Create**.

Then:

- **Branding:** optionally the app's home page and the privacy policy link
  (`https://<your-site>.pages.dev/privacy.html`, see [the phone app](phone-app.md#privacy-and-publishing-on-google-play)).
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

On a computer with Java (Android Studio includes it; `keytool` is in its `jbr/bin` folder), in the folder with the
keystore file:

```bash
keytool -list -v -keystore release.jks -alias <key alias>
```

Use the keystore file and key alias from the `ANDROID_KEYSTORE_B64` and `ANDROID_KEY_ALIAS` secrets. If you only have
the base64 text, turn it back into the file first: `base64 -d keystore.txt > release.jks` (on Windows PowerShell:
`[IO.File]::WriteAllBytes("release.jks", [Convert]::FromBase64String((Get-Content keystore.txt -Raw)))`).
It asks for the keystore password, then prints the certificate. Copy the line that starts with **`SHA1:`**, like
`SHA1: 1A:2B:3C:…` (20 pairs).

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

## When something doesn't work

| The app says | What to check |
| --- | --- |
| Google doesn't recognise this copy of the app | The Android client's package name and SHA-1 (step 4), or wait an hour after making it. A debug build needs its own client. |
| The Google Drive API isn't turned on for this app yet | Step 2, in the same project as the client. |
| Access blocked (on Google's screen) | While in Testing: add the account as a test user, or publish the app. |
| Money Timeline no longer has access to your Google Drive. Sign in again | Access was removed in the Google account, or (in Testing) 7 days passed. Tap Sign in again. |
| Google Play services is missing or out of date | The phone has no Play Store (some Huawei phones, for example). Use Download a backup. |

## For developers

- Native: `mobile/android/app/src/main/java/app/moneytimeline/planner/GoogleDrivePlugin.java` (registered in
  `MainActivity`), with `com.google.android.gms:play-services-auth` (version in `mobile/android/variables.gradle`).
  It uses Google Identity Services' `AuthorizationClient` for the `drive.appdata` scope and gives the page a
  short-lived access token; silently once allowed.
- Page: the Drive calls are `MTCloud.appdata` in `src/cloud.js` (unit tests in `test/unit/cloud.test.js`); the card,
  automatic backups and restore are `src/app/gdrive-ui.js`; the e2e test (`test/e2e/drive-backup.spec.js`) fakes the
  plugin and Drive's API.
