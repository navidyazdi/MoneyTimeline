# Money Timeline

![Beta](https://img.shields.io/badge/status-beta-orange)
![Privacy first](https://img.shields.io/badge/privacy-first-0E7C66)
![Encrypted](https://img.shields.io/badge/encryption-AES--256-0E7C66)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**See your money month by month: what comes in, what goes out and what you'll have.**

Add your income, costs, loans, savings and goals once. Money Timeline shows where your money is heading over the coming
months and years, warns you before a month runs short, and lets you try out a plan B before you decide.

> **Money Timeline is in beta.** It works well every day, but things may still change. Keep a backup of your plan.

<p align="center">
  <img src="docs/screenshots/overview.png" alt="The Overview: your balance, money in and out, and what's coming up" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/phone-overview.png" alt="Overview on a phone" width="30%">
  &nbsp;
  <img src="docs/screenshots/phone-months.png" alt="Month by month on a phone" width="30%">
  &nbsp;
  <img src="docs/screenshots/phone-plan.png" alt="Your plan on a phone" width="30%">
</p>

<sub>The screenshots show the demo plan of a made-up family.</sub>

## What you can do

- 📅 **Month by month:** every month's money in and out, and what's left at the end of it.
- 🌊 **Cash flow:** where the money goes, from each income to every category and item, for a month, quarter, year, the whole plan or your own dates.
- 📈 **Look ahead:** your balance years from now, and the lowest point on the way.
- 🔀 **Plan B:** try a change (a new job, paying a loan off faster) side by side with your plan.
- 🏦 **Loans and goals:** see when each loan is paid off and when you reach each goal.
- 🔔 **Agenda:** reminders for the bills and events that are coming.
- 📊 **Dashboards:** make your own charts.
- 🌙 **Light and dark**, on a computer and on a phone.

## Your data is yours

🔒 **Privacy first.** No account, no tracking, no ads. Your plan stays on your own device. Nothing about you or your plan is sent anywhere,
unless you choose a backup place yourself.

🔐 **Full local encryption.** Set a password and your plan is encrypted on your device (AES-256) before it is saved
anywhere: on your computer, in your browser, in a backup and in the cloud. Without your password or recovery code,
nobody can read it, not even us.

📄 [Privacy policy](src/pwa/privacy.html)

## Get it

| Where | How | Download |
|---|---|---|
| ![HTML](https://img.shields.io/badge/-HTML_file-E34F26?logo=html5&logoColor=white) | One file that runs in any browser. Nothing to install: download it, open it, start planning. | [money-timeline.html](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline.html) |
| ![Android](https://img.shields.io/badge/-Android-3DDC84?logo=android&logoColor=white) | Open the APK on your phone and allow installing it when Android asks. | [money-timeline.apk](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline.apk) |
| ![Docker](https://img.shields.io/badge/-Docker-2496ED?logo=docker&logoColor=white) | Your own little server at home, with a saved history of every change. | [Run it with Docker](#run-it-with-docker) |
| ![iPhone](https://img.shields.io/badge/-iPhone-000000?logo=apple&logoColor=white) | Open the address in Safari, tap Share, then **Add to Home Screen**. It opens like an app, also offline, with Google Drive or iCloud backup. | [navidyazdi.github.io/MoneyTimeline](https://navidyazdi.github.io/MoneyTimeline/) |

Just curious? Try the [demo](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline-demo.html)
with a made-up family's plan.

### Run it with Docker

```bash
git clone https://github.com/navidyazdi/MoneyTimeline.git
cd MoneyTimeline
docker compose up -d
```

Then open http://localhost:8080.

## Back up where you like

Keep a copy of your plan in your own cloud, kept up to date after every change. An encrypted plan stays encrypted.

![Dropbox](https://img.shields.io/badge/Dropbox-0061FF?logo=dropbox&logoColor=white)
![Google Drive](https://img.shields.io/badge/Google_Drive-4285F4?logo=googledrive&logoColor=white)
![OneDrive](https://img.shields.io/badge/OneDrive-0078D4)
![iCloud Drive](https://img.shields.io/badge/iCloud_Drive-3693F3?logo=icloud&logoColor=white)
![Nextcloud](https://img.shields.io/badge/Nextcloud-0082C9?logo=nextcloud&logoColor=white)
![Synology](https://img.shields.io/badge/Synology-4A4A4A?logo=synology&logoColor=white)
![WebDAV](https://img.shields.io/badge/WebDAV-555555)
![SFTP and FTP](https://img.shields.io/badge/SFTP_%2F_FTP-555555)

How to connect each one: [docs/cloud-backup.md](docs/cloud-backup.md).

## Not financial advice

Money Timeline does the sums for the plan you enter. It doesn't give financial advice.

## For developers

Building, testing and how the code is laid out: [docs/development.md](docs/development.md).
Every version and what changed: [CHANGELOG.md](CHANGELOG.md).

## License

MIT © 2026 Navid Yazdi. See [LICENSE](LICENSE).
