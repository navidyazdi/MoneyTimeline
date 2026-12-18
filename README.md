<div align="center">

<img src="src/pwa/icon-192.png" alt="" width="76" height="76">

# Money Timeline

**How much will you have, and when?**

Your money, month by month and years ahead: every bill, loan and salary on one timeline,<br>
so you see the amount you'll have on any day before you get there.

[![Open it: money.navidyazdi.com](https://img.shields.io/badge/open_it-money.navidyazdi.com-0E7C66?style=for-the-badge)](https://money.navidyazdi.com/)
[![Download](https://img.shields.io/github/v/release/navidyazdi/MoneyTimeline?style=for-the-badge&label=download&color=7C5CD6)](https://github.com/navidyazdi/MoneyTimeline/releases/latest)

![Privacy first](https://img.shields.io/badge/privacy-first-0E7C66)
![Encrypted](https://img.shields.io/badge/encryption-AES--256-0E7C66)
![No account](https://img.shields.io/badge/account-none_needed-0E7C66)
![Works offline](https://img.shields.io/badge/works-offline-0E7C66)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Beta](https://img.shields.io/badge/status-beta-orange)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
  <img src="docs/readme/hero-light.svg" alt="A made-up family's balance over the next three years, with their plan and a plan B side by side, both staying above their safety buffer" width="100%">
</picture>

<sub>Every picture here comes from the demo plan of a made-up family, never a real one.</sub>

</div>

<table>
  <tr>
    <td align="center" width="25%">🔒<br><b>Yours, and only yours</b><br><sub>No account, no tracking. The plan stays on your device, encrypted if you like.</sub></td>
    <td align="center" width="25%">🔀<br><b>Plan A or plan B?</b><br><sub>Try a change next to your plan and see the difference in every month.</sub></td>
    <td align="center" width="25%">📅<br><b>Any day, any year</b><br><sub>Pick a date and see what you'll have on it, and why.</sub></td>
    <td align="center" width="25%">🏦<br><b>Every detail</b><br><sub>Loans of every kind, the interest, the payoff month, money between friends.</sub></td>
  </tr>
</table>

## Why Money Timeline

A budget app tells you what you spent. Money Timeline tells you what's coming:

- **When can I pay off which loan?** Each loan, with its own interest and type, shows the month it's done, and how much
  sooner an extra payment makes it.
- **How much will I have on 14 March?** Pick any date, also years ahead, and see your balance on it.
- **Why that much?** Double-click any number and follow it down to the payments that make it.
- **What if?** A new job, a baby, a smaller mortgage: try it as plan B before you decide.
- **Will I run short?** It warns you before a month drops below your safety buffer.
- **And it stays yours.** No account, no ads, no analytics. Nobody else can see your plan, the author included.

## See it

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🔀 Compare your plans</h3>
      <p>Pick a plan B and see it next to your plan: the balance at the end, the lowest point, what you save each month, and its line on the chart.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/scenarios-dark.webp">
        <img src="docs/readme/scenarios-light.webp" alt="Choosing a plan B in Compare plans: a table of differences, then both lines on the balance chart" width="100%">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h3>🏦 Loans, down to the interest type</h3>
      <p>Fixed payment, linear, interest only or payments until a month. Change the payment and the payoff month and total interest follow.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/loan-dark.webp">
        <img src="docs/readme/loan-light.webp" alt="Editing a loan: switching its type and raising the payment moves the payoff month earlier" width="100%">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📅 How much on a given day</h3>
      <p>Pick a date and see your balance on it, how much is above your safety buffer, and what's still to come that month.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/date-dark.webp">
        <img src="docs/readme/date-light.webp" alt="Picking 14 March in the date picker and seeing the balance on that day" width="100%">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h3>🔍 Why you'll have that much</h3>
      <p>Double-click any number. It opens the sum behind it, and every line of that opens again, down to each payment.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/why-dark.webp">
        <img src="docs/readme/why-light.webp" alt="Double-clicking a total balance opens its breakdown by account, then every payment of the month" width="100%">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📊 Every month, in and out</h3>
      <p>What comes in and goes out each month, by type or day by day, with the lowest point of your current account.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/month-dark.webp">
        <img src="docs/readme/month-light.webp" alt="A month's money in and out by type, then switched to day by day" width="100%">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h3>👥 Money between you and others</h3>
      <p>Lent a friend money, or paid for a concert together? Keep track of who owes whom.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/people-dark.webp">
        <img src="docs/readme/people-light.webp" alt="Recording €85 of concert tickets paid for Lena; her balance updates" width="100%">
      </picture>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📈 Your own dashboards</h3>
      <p>Make the charts you want with a simple form, or write the query yourself: <code>SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category</code>.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/dashboards-dark.webp">
        <img src="docs/readme/dashboards-light.webp" alt="Adding a donut chart of the next twelve months' costs by category to a dashboard" width="100%">
      </picture>
    </td>
    <td width="50%" valign="top">
      <h3>🔐 Encrypted with your password</h3>
      <p>AES-256, with a key made from your password. Locked, it shows nothing; without your password or recovery code nobody can open it.</p>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/readme/secure-dark.webp">
        <img src="docs/readme/secure-light.webp" alt="Setting a password, saving the recovery code, locking the app and unlocking it again" width="100%">
      </picture>
    </td>
  </tr>
</table>

And more: 🌊 **cash flow** from every income to every cost, 🧾 **bills** with what's paid and what's still to pay,
🔔 an **agenda** with reminders, 🏦 your **bank statement** next to the plan, 🎯 **goals** and **budgets**, in
English, Dutch and Persian, 🌙 light and dark, on a computer and on a phone.

## Get it

| Where | How | Get it |
|---|---|---|
| ![iPhone and web](https://img.shields.io/badge/-iPhone_and_web-000000?logo=apple&logoColor=white) | Open the address. On an iPhone, in Safari: Share, then **Add to Home Screen**. It opens like an app, also offline, with Google Drive or iCloud backup. | [money.navidyazdi.com](https://money.navidyazdi.com/) |
| ![Android](https://img.shields.io/badge/-Android-3DDC84?logo=android&logoColor=white) | Open the APK on your phone and allow installing it when Android asks. | [money-timeline.apk](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline.apk) |
| ![HTML](https://img.shields.io/badge/-HTML_file-E34F26?logo=html5&logoColor=white) | One file that runs in any browser. Nothing to install: download it, open it, start planning. | [money-timeline.html](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline.html) |
| ![Docker](https://img.shields.io/badge/-Docker-2496ED?logo=docker&logoColor=white) | Your own little server at home, with a saved history of every change. | [Run it with Docker](#run-it-with-docker) |

Just curious? Try the [demo](https://github.com/navidyazdi/MoneyTimeline/releases/latest/download/money-timeline-demo.html)
with the made-up family's plan.

### Run it with Docker

```bash
git clone https://github.com/navidyazdi/MoneyTimeline.git
cd MoneyTimeline
docker compose up -d
```

Then open http://localhost:8080.

## Your data is yours

🔒 **Privacy first.** No account, no tracking, no ads. Your plan stays on your own device. Nothing about you or your plan
is sent anywhere, unless you choose a backup place yourself. The web app's host only serves the app's code: it never
sees your plan.

🔐 **Full local encryption.** Set a password and your plan is encrypted on your device (AES-256-GCM, with a key from
your password through PBKDF2) before it is saved anywhere: on your computer, in your browser, in a backup and in the
cloud. Without your password or recovery code, nobody can read it, not even us.

📄 [Privacy policy](https://money.navidyazdi.com/privacy.html)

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
Every version and what changed: [CHANGELOG.md](CHANGELOG.md). The pictures above are made by
`node scripts/readme-media.mjs` from the demo plan.

## License

MIT © 2026 Navid Yazdi. See [LICENSE](LICENSE).
