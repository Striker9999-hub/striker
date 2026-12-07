# User guide: plan

Status: **plan only** (8 Dec 2026). No page here is written yet except
`../setup-guide.md`, which becomes `setup.md`. The in-app help panel and
screenshots are planned in [in-app-help.md](in-app-help.md); the list of
screenshots is [screenshots.md](screenshots.md).

## Rules for every page

- **One source.** The pages are Markdown files in this folder. The same
  files are published on GitHub Pages and bundled into the extension's
  help panel (M11). Nothing is written twice.
- **Plain words, short pages.** Every page starts with what to do, then
  says why. Details go in "Learn more" blocks (`<details>`), the same
  pattern the app uses.
- **Numbers come from the code.** Caps, gaps and windows are quoted from
  `shared/limits.ts`. A test (M11) checks that the numbers in the guide
  match the code, like the update-banner test does for sender versions.
- **No private data.** Examples use made-up people and `example.com`
  addresses. Screenshots come from a test account
  ([screenshots.md](screenshots.md)).
- **Relative links only** (`limits.md#google-quotas`), so links work on
  GitHub, on Pages and in the help panel.

## The pages

| File | Page | What it covers |
|---|---|---|
| `quick-start.md` | Quick start: your first campaign | Install → setup (link) → profile → import a CSV → Start a campaign with this list → Prepare → Review → send a test email to yourself → approve → watch Send & track. One screen per step, about 10 lines each. |
| `setup.md` | Setup | Moved from `docs/setup-guide.md` (8 steps, FAQ, screenshots). The old path stays as a one-line pointer, because the app and README link to it. |
| `deliverability.md` | Getting your emails delivered | Ramp-up: start at 5–10 a day for the first week and raise slowly; never jump to the max on a new or quiet account. Complaint rate: why "Report spam" matters more than anything else, and what keeps it low (relevant people, a real reason to write, the opt-out line). One link at most, no images, no attachments (Striker sends plain text plus a matching simple HTML copy). Bounces: what they are, why Striker pauses after too many, cleaning a list. Friend testing: send to 2–3 friends on Gmail and Outlook first, ask them to check the inbox, spam and Promotions, and to reply. |
| `contacts.md` | Contacts and CSV files | The columns Striker reads, an example file, how duplicates and excluded addresses are handled, lists, ticks, "left out of this campaign" (ticks kept), the do-not-contact list. |
| `templates.md` | Writing a template | Placeholders, the subject line, length, the opt-out line (can be reworded, never removed), what the AI step does and doesn't change, examples of a good and a weak first line. |
| `limits.md` | Limits explained | Three groups: **Striker's caps** (daily range with one random total a day, hard max 70, random gap of at least 5 minutes, Mon–Fri 09:00–17:00 in the recipient's time zone, 3 test emails a day, which all count toward the daily total; Send now skips only the window and the random gap). **Google's quotas** (personal Gmail: 100 recipients a day from scripts, 90 minutes a day of trigger run time; Workspace is higher; what Striker does when one is reached). **AI quotas** (free Gemini limits per minute and per day, what "busy" means, the backup model, paid options later). Each with "why this limit exists". |
| `privacy.md` | Privacy and your data | The privacy policy (M11 §5 of `../m11-polish-design.md`): no Striker server, what stays in the browser, what's in your Sheet and Gmail, what goes to the AI provider (and the free-tier notice), per-site access, how to delete everything. This page is also the store's privacy policy URL. |
| `legal.md` | Legal basics (not legal advice) | What usually applies to one-to-one job-search emails: identify yourself, a working opt-out, honour it fast (the do-not-contact list), don't buy lists, no misleading subject lines; short notes on CAN-SPAM, GDPR/UK GDPR legitimate interest and Canada's CASL; "check your own country's rules". Clearly marked "not legal advice" at the top. |
| `troubleshooting.md` | Troubleshooting | Organised by what you see: "Not connected", "needs permission", the unverified-app warning, sending paused (bounces, Google quota, permission), "waiting for gap" or "outside window", an email marked "uncertain", the AI is busy or the key is rejected, no Striker menu in the Sheet. Each entry: what it means → what to do → Learn more. |
| `stopping.md` | Stopping and uninstalling | See below. |
| `updates.md` | Updates | How the extension updates, how the sender updates (the banner, what changed, never silent), checking your sender version (Sheet → Striker → Show status), going back. |
| `index.md` | Home page of the guide | One line per page, plus a "Start here" link to Quick start. |

### Stopping and uninstalling (`stopping.md`)

This page matters most for safety, so it is planned in full.

**Removing the extension does not stop emails already in the queue.** The
sender is a script in your own Google account that runs every minute
whether Chrome is open or not.

- **To pause:** Striker → Send & track → Pause. Nothing is sent until you
  resume. Queued emails stay queued.
- **To stop for good (keep the Sheet):** in Striker, cancel the queued
  emails, then remove the extension. Or, without the extension: open the
  Sheet → Extensions → Apps Script → Triggers (clock icon) → delete the
  `strikerTick` trigger. Nothing runs after that. Setup / repair would
  install it again.
- **To remove everything:**
  1. Delete the trigger (above).
  2. Delete the Sheet. Its script goes with it.
  3. Remove the script's access in your Google account
     (myaccount.google.com → Security → Third-party connections).
  4. In Striker, Settings → Delete all data, then remove the extension.
- **What is left afterwards:** emails already sent stay in Gmail Sent.
  The send log disappears with the Sheet.

Two app changes would make this simpler. They are proposed for M11 and
not built:
- **An uninstall page.** `browser.runtime.setUninstallURL` (no permission
  needed) opens `stopping.md` on Pages right after the extension is
  removed. The URL carries no data.
- **A "Pause sending" item in the Sheet's Striker menu.** This is a sender
  change, so the user can pause without the extension.

## Where each page appears in the app

| Place | What it shows | Pages |
|---|---|---|
| **Welcome page** (first install; today `onInstalled` opens Setup) | Three lines: what Striker does, that you own everything, the safe pace. Buttons: **Start setup** (primary), "Read the quick start", "Privacy". | quick-start, privacy |
| **Setup** (each step) | Learn more blocks and the FAQ already there; "Setup guide with pictures" opens `setup.md`. | setup, troubleshooting |
| **Contacts**: import card and list page | ⓘ on the column names; Learn more "CSV format" | contacts |
| **Profile → template and opt-out line** | ⓘ on placeholders; Learn more "What makes a good first line" | templates, legal |
| **Settings → sending pace** | ⓘ on each limit; Learn more "Why these limits", "Ramp up slowly" | limits, deliverability |
| **Settings → AI** | ⓘ on the free tier and the backup model | limits#ai-quotas, privacy |
| **Review** | ⓘ on the opt-out line and "one link" warnings | deliverability, legal |
| **Send & track** | Status chips link to their troubleshooting entry; the Pause card links to "Stopping" | troubleshooting, stopping |
| **Update banner** | "What changed" links to the release notes | updates |
| **Settings → Delete all data** | Learn more "This doesn't stop the sender" | stopping |
| **Help button "?"** (M11) | Every page, searchable, in a side panel | all |
| **Store listing and README** | Links to Pages: index, privacy | index, privacy |

ⓘ hints stay one sentence. Learn more blocks stay under about 5 lines and
end with a link to the full page.

## Publishing on GitHub Pages

- **What's published:** only this folder (`docs/guide/`), not the design
  docs. URL: `https://striker9999-hub.github.io/striker/`; the privacy
  policy is `…/privacy`.
- **How:** a GitHub Actions workflow (`.github/workflows/pages.yml`) runs
  on pushes to `main` that touch `docs/guide/**`. It builds the folder
  with Jekyll (GitHub's default theme, no plugins) and deploys it with
  `actions/deploy-pages`. Images are served from `docs/guide/img/`, the
  same files the extension bundles.
- **No tracking** on the site: no analytics, no external fonts, no
  embedded videos. The privacy policy says so.
- **Links from the app** to Pages open in a new tab. The help panel never
  loads them; it shows its bundled copy ([in-app-help.md](in-app-help.md)).
- **Setting it up once:** repo Settings → Pages → Source: GitHub
  Actions. That's a manual step for the repo owner.

## Order of work

1. Move `docs/setup-guide.md` to `setup.md` (with a pointer at the old
   path); write `stopping.md` and `limits.md` first, because they cover
   the safety facts.
2. `quick-start.md`, `troubleshooting.md`, `privacy.md`.
3. The rest.
4. Pages workflow, then the app links (Learn more, welcome page, uninstall
   URL).
5. Help panel and screenshots with M11 ([in-app-help.md](in-app-help.md)).

Steps 1–3 are docs only and can be done any time. Step 4 touches the app
and comes with M11.
