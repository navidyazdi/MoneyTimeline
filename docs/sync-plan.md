# Plan: sync between devices, end-to-end encrypted

Status: plan, nothing built yet (30 Nov 2026). Target version: 0.28.

## What it is

Optional. Someone turns on **Sync** on one device, writes down a **sync code**, and types that code on their other
devices: the Android app, the iPhone web app, or the page on a computer. After that their plan is the same everywhere.

Rules:
- **Our server can never read a plan.** Everything is encrypted on the device before it is sent, with a key that only
  the devices have.
- **No account and no email.** The sync code is the only key.
- **Lose the code and every device, and the plan is gone.** Nobody can reset it. The app says this before the code
  is shown, and asks the person to type part of it back.
- Off by default. Nothing changes for people who don't turn it on.

## The sync code

- 160 random bits, made on the device with `crypto.getRandomValues`. It is never sent anywhere.
- It is shown in the same form as the recovery code in `src/vault.js`: 32 characters in groups of four, with no
  letters that look alike. Typing O for 0 or I for 1 still works (`normRecovery`).
- **New:** a 33rd character as a checksum, so a typo is caught before anything is sent ("check the code").
- 160 bits can't be guessed. Adding numbers or making it longer doesn't help; randomness does. There is no slow
  key stretching (PBKDF2), because it only helps against weak passwords, and this code isn't one.
- Later, maybe: a QR code on the first device to scan with the second, so nobody has to type it.

## Keys made from the code (on the device, HKDF-SHA256)

| Key | How | What for | Who sees it |
|---|---|---|---|
| `syncId` | HKDF(code, info `mt-sync-id`), 128 bits | The name of the box on the server | The server |
| `authKey` | HKDF(code, info `mt-sync-auth`), 256 bits | Proves the device may read and write that box | The server checks it, and stores only its SHA-256 |
| `encKey` | HKDF(code, info `mt-sync-enc`), AES-256-GCM | Encrypts the plan | **Never leaves the device** |

The salt is fixed (`money-timeline-sync-v1`). The keys can't be worked out from each other, so knowing `syncId` and
`authKey` (the server's view) says nothing about `encKey`.

## What is sent

```json
{ "v": 1, "rev": 42, "iv": "…", "data": "…" }
```

- `data` is the plan, the same JSON as `planPayload()`, encrypted with AES-256-GCM under `encKey`.
- The additional data (AAD) is `money-timeline-sync-v1|<syncId>|<rev>`. If the server hands back another box's
  data, or an older copy under a newer number, decryption fails and the app says so.
- **Rollback:** every device remembers the highest `rev` it has seen and refuses anything lower ("the server sent an
  older copy").
- **What the server still learns:** when you sync, roughly how big the plan is, and your IP address at the moment of
  a request (it doesn't store it). It learns nothing about the plan itself.
- **A password on the plan:** if the plan is also locked with a password (vault), the sync code is kept on the
  device encrypted under the vault key, like the cloud backup passwords (`bkSecrets`). Without a password it is
  kept like the plan itself, in the device's own storage.

## The server

A small service with one job: keep encrypted boxes. Recommended: a **Cloudflare Worker with D1** (its SQLite).
- It is free for this size and needs no server to patch.
- It runs next to Cloudflare Pages, where the iPhone web app already lives.
- Alternative: a route in `server/server.mjs` on a small VPS, which is more work to run.

API (all over HTTPS; `Authorization: Bearer <authKey>` on every call):

| Call | Does |
|---|---|
| `PUT /v1/box/:syncId` with `If-Match: <rev>` | Stores a new version. The first PUT creates the box and stores SHA-256(authKey). It answers 409 when the box has moved on, so the device gets the newer copy first. |
| `GET /v1/box/:syncId` (with `If-None-Match`) | The latest version, or 304 when nothing changed |
| `GET /v1/box/:syncId/versions`, `GET …/versions/:rev` | The last 30 versions (still encrypted), for "restore an older copy" |
| `DELETE /v1/box/:syncId` | Deletes the box and all its versions at once. This is the "delete my data" button. |

Rules for the server:
- **Access:** a wrong or missing key gets the same 404 as a box that doesn't exist, so nobody can probe which boxes
  exist. Keys are compared in constant time.
- **Limits:**
  - 5 MB per version and 30 versions per box.
  - Rate limits per IP and per box.
  - A box nobody has touched for 18 months is deleted. The privacy policy says so.
- **No logs** of bodies, keys or IP addresses. Errors are logged without them.
- **CORS:** only the app's own addresses: the web app, `localhost` for the Docker app, and the Android app's
  `https://localhost`.
- **Backups of the database:** still only encrypted data. Deleting a box removes it from the backups after at
  most 30 days. The privacy policy says so.

## In the app

- **The sync engine:** a new part, `src/sync.js` (pure, testable in Node like `vault.js`) plus `src/app/sync-ui.js`.
  - **Push:** after a save, once changes stop for 5 seconds (the same timing idea as the cloud backup), the device
    sends the plan.
  - **Pull:** when the app opens and when it comes back to the front.
  - **Offline:** changes wait and go when the network is back. The save status says "Synced 2 min ago" or
    "Waiting to sync".
- **Settings, "Sync between devices":**
  1. Turn on: the warning, then the code, "I wrote it down", then type back two of its groups.
  2. Add this device: type the code. If this device already has a plan, it asks which one to keep. The other plan
     is downloaded as a backup file first, so nothing is lost.
  3. Turn off on this device: the plan stays here and stops syncing.
  4. Delete my data from the server: asks once more, then deletes the box (every device stops syncing).
  5. Show the code again: only after the plan's password, if one is set.
- **Conflicts:** when two devices changed the plan before syncing, the second one gets a 409. It then asks:
  "Your plan was changed on another device. Use that one, or keep this one?" The version not chosen stays in the
  versions list. Later (0.29), items could merge by their `id`, like a three-way merge with the last synced copy as
  the base.

## Privacy and Play

Before release:
- **Privacy policy:** rewrite "If we ever store data for you" in `src/pwa/privacy.html` to describe the feature as it
  is. Update the Privacy card in `src/app/about.js` too.
- **Play Console, Data safety:**
  - Re-answer the form; the feature is optional.
  - Google's form treats end-to-end encrypted data differently from data the developer can read. Check its current
    wording when filling it in.
  - Delete-my-data is in the app, with no account needed.
- **Location:** say where the server runs (Cloudflare's region) and that only encrypted data is stored there.

## Tests

- **Unit (`test/unit/sync.test.js`):**
  - The code: format, checksum, a typo is caught.
  - Fixed test vectors for `syncId`, `authKey` and `encKey`, so a change in derivation can never slip in.
  - Encryption: decrypt works; a wrong box, a wrong `rev` or a changed byte fails.
  - Rollback is refused.
- **Server (integration):**
  - Create, then a wrong key gets a 404.
  - 409 on an old `If-Match`; the size limit; versions; DELETE removes everything.
  - Nothing readable is stored: the test plan's text is never in the database file.
- **e2e:**
  - Two browser contexts as two phones: a change on one shows up on the other.
  - Offline, then online, it syncs.
  - The conflict question.
  - Delete-my-data.
  - The phone app still asks no other server for anything while sync is off.
- **Before launch:** a second look at the crypto and server code by someone else.

## Steps and estimate (about 1.5 to 2 weeks)

1. `src/sync.js`: code, keys, the envelope, tests. 1 to 2 days.
2. The server (Worker + D1), its tests and deployment. 2 to 3 days.
3. The app: sync engine, Settings card, status, conflict question, e2e tests. 3 to 4 days.
4. Privacy policy, Play form, docs, release 0.28. 1 day.

## Decisions to make

- **Hosting:** Cloudflare Worker (recommended) or your own server.
- **Code style:** letters in groups (recommended; already built, no word list to license or translate) or 12 words.
- **History:** how many versions the server keeps (proposal: 30) and after how long an unused box is deleted
  (proposal: 18 months).
- **The online page:** whether it also gets sync. It runs inside another platform's page, which may not allow calls
  to our server. Proposal: the phone apps, the page file and the Docker app first.
