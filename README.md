# Striker

A Chrome extension for job-search outreach. It sends personal emails from
your own Gmail at a safe pace, and you review every email before it goes.

- **The sender is yours.** Emails go out through a Google Sheet and a small
  script in your own Google account. There's no Striker server.
- **Safe limits.** At most 70 emails a day, at least 5 minutes apart,
  weekdays during business hours, and an opt-out line in every email.
- **Your data stays with you:** in your browser and your own Sheet.

## Get started

- **[Setup guide](docs/setup-guide.md):** create the Sheet, add the
  sender, connect the extension (about 10–15 minutes).
- Inside the extension, Home → Setup walks you through the same steps.
- **Removing the extension does not stop emails already queued.** The
  sender runs in your Google account: pause it in Striker first, or delete
  its trigger (Sheet → Extensions → Apps Script → Triggers).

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
