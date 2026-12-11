# Cloud backup

The page file backs up from the browser while it is open: to a synced folder (OneDrive, Google Drive, Dropbox,
iCloud Drive), to Dropbox, or to your own cloud with WebDAV (your server has to allow CORS).

The Docker app sends a copy of your plan to your cloud after every change. It waits until you stop changing things for
a moment (30 seconds by default, you can change it), then sends three files: the latest copy, one for each weekday and
one for each month. A locked (encrypted) plan is sent locked. If a backup fails, it is tried again a minute later. You
can add more than one destination. With `MT_BACKUP_DIR` set, a JSON copy also goes to that folder after every change.

## What each destination needs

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
  (on Windows with the iCloud app, for example `C:/Users/you/iCloudDrive/MoneyTimeline`).

If you open the app under another name than `localhost:8080`, register that redirect URI instead.
Passwords and keys stay in the database on your computer. The app never shows them again.

## Encryption

Settings, Password and encryption: with a password the plan is encrypted with AES-256-GCM wherever it is stored: in the
page file, in the browser, on the server, in downloaded backups and in the cloud.

- The key comes from the password with PBKDF2-SHA256, 600,000 rounds. A recovery code (160 random bits) is the only other way in.
- Forget both and nobody can open the plan. Keep the recovery code away from this computer, for example in a password manager.
- After turning it on, the Docker app offers to remove the unencrypted versions and daily backup files from before.
