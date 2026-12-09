# Striker

A Chrome extension for job-search outreach. It researches companies, helps
you write personal emails, and sends them from your own Gmail at a safe
pace. You review and approve every email before it goes.

- **The sender is yours.** Emails go out through a Google Sheet and a small
  script in your own Google account. There's no Striker server.
- **Safe limits.** At most 70 emails a day, at least 5 minutes apart,
  weekdays during business hours in each recipient's time zone, with an
  opt-out line by default.
- **Your data stays with you:** in your browser and your own Sheet.

## Quick start

1. Download `striker-1.0.0-chrome.zip` from the
   [latest release](https://github.com/Striker9999-hub/striker/releases/latest),
   unzip it, open `chrome://extensions`, turn on **Developer mode** and
   **Load unpacked** the folder.
2. Set up your sender (about 10–15 minutes): Striker → Home → Setup, or the
   [setup guide](https://striker9999-hub.github.io/striker/setup.html).
3. Import a CSV of contacts, start a campaign, review, approve and send.

- **User guide:** <https://striker9999-hub.github.io/striker/>
  ([quick start](https://striker9999-hub.github.io/striker/quick-start.html))
- **Privacy policy:** <https://striker9999-hub.github.io/striker/privacy.html>
- **Problems or ideas:** [GitHub Issues](https://github.com/Striker9999-hub/striker/issues)
- **Removing the extension does not stop emails already queued.** Pause
  sending in Striker first; see
  [Stopping and uninstalling](https://striker9999-hub.github.io/striker/stopping.html).

## For developers

- Requirements: [docs/requirements.md](docs/requirements.md)
- Progress: [docs/roadmap.md](docs/roadmap.md)
- UI rules: [docs/design-system.md](docs/design-system.md)
- User guide plan: [docs/guide/](docs/guide/README.md)
- Commands and project rules: [CLAUDE.md](CLAUDE.md)

```
npm test            # unit and equivalence tests
npm run typecheck
npm run build       # extension → .output/chrome-mv3
npm run build:gas   # sender → apps-script/dist/
```
