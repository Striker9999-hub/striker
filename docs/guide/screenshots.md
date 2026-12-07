# Screenshots

The one list of every picture in the guide and the help panel. The plan is
in [in-app-help.md](in-app-help.md) §3–4.

Status: **none taken yet** (8 Dec 2026). "Last checked" stays "–" until
the picture exists and has been compared with Google's live screen.

## Checklist before committing a picture

- [ ] Taken in the test Google account, never the real sending account.
- [ ] Avatar, email address and account name cropped or replaced.
- [ ] No Sheet ID, script ID, deployment URL, API key or connection code
      visible (blur or `XXXX`).
- [ ] Annotated with `scripts/annotate-screenshots.py` from
      `img/screenshots.json` (one or two marks, no text in the image).
- [ ] WebP, ≤ 1280 px wide, under 80 KB.
- [ ] Alt text written below and used in the page.
- [ ] "Last checked" set to today.

## Google screens (annotated)

| Id | File | Used in | Shows / circled | Alt text | Last checked |
|---|---|---|---|---|---|
| sheet-new | `img/sheet-new.webp` | setup §2 | A new, empty Sheet; the title field | An empty Google Sheet. The title field, top left, is circled. | – |
| sheet-apps-script | `img/sheet-apps-script.webp` | setup §3 | Extensions menu open; "Apps Script" | Google Sheets with the Extensions menu open. "Apps Script" is circled. | – |
| editor-code | `img/editor-code.webp` | setup §3 | The script editor with Code.gs selected; the Save icon | The Apps Script editor showing Code.gs. The Save icon is circled. | – |
| sheet-striker-menu | `img/sheet-striker-menu.webp` | setup §4 | The Striker menu; "Set up / repair" | The Striker menu in the Sheet. "Set up / repair" is circled. | – |
| consent-review | `img/consent-review.webp` | setup §4 | "Authorization required"; "Review permissions" | The "Authorization required" box. "Review permissions" is circled. | – |
| consent-unverified | `img/consent-unverified.webp` | setup §4, troubleshooting | "Google hasn't verified this app"; "Advanced", then "Go to … (unsafe)" | Google's "hasn't verified this app" screen. "Advanced" and the "Go to" link below it are circled. | – |
| consent-allow | `img/consent-allow.webp` | setup §4 | The permissions list; "Allow" | Google's permission screen listing Gmail and Sheets access. "Allow" is circled. | – |
| deploy-new | `img/deploy-new.webp` | setup §5 | Deploy menu; "New deployment" | The Apps Script editor with the Deploy menu open. "New deployment" is circled. | – |
| deploy-settings | `img/deploy-settings.webp` | setup §5 | Type Web app; Execute as Me; Who has access Anyone | The New deployment dialog. Web app, "Execute as: Me" and "Who has access: Anyone" are circled. | – |
| deploy-url | `img/deploy-url.webp` | setup §5 | The deployment result; "Copy" under the web app URL | The deployment result. The Copy button under the web app URL is circled. | – |
| settings-webapp-url | `img/settings-webapp-url.webp` | setup §6 | The Settings tab; the WEBAPP_URL value cell | The Sheet's Settings tab. The value cell next to WEBAPP_URL is circled. | – |
| connection-code | `img/connection-code.webp` | setup §7 | The connection code dialog; the code (blurred) and "Copy" | The Striker dialog in the Sheet with a blurred connection code. "Copy" is circled. | – |
| aistudio-create-key | `img/aistudio-create-key.webp` | Connect AI, limits | AI Studio API keys page; "Create API key" | Google AI Studio's API keys page. "Create API key" is circled. | – |
| aistudio-copy-key | `img/aistudio-copy-key.webp` | Connect AI | The new key (blurred); the copy icon | A new API key, blurred. The copy icon next to it is circled. | – |
| editor-triggers | `img/editor-triggers.webp` | stopping, troubleshooting | Triggers page; the `strikerTick` row's menu → "Delete trigger" | The Apps Script Triggers page. The strikerTick trigger's "Delete trigger" item is circled. | – |
| account-connections | `img/account-connections.webp` | stopping, privacy | Google account → third-party connections; the script's entry and "Delete all connections" | Google account third-party connections. The sender script's entry is circled. | – |
| executions | `img/executions.webp` | troubleshooting, limits | Apps Script Executions; the Duration column | The Apps Script Executions list. The Duration column is circled. | – |

## Striker screens (Quick start only, light and dark, no marks)

| Id | Files | Used in | Shows | Alt text | Last checked |
|---|---|---|---|---|---|
| qs-import | `img/qs-import.{light,dark}.webp` | quick-start | CSV import result with "Start a campaign with this list" | Striker's import result: 12 contacts imported, with the "Start a campaign with this list" button. | – |
| qs-review | `img/qs-review.{light,dark}.webp` | quick-start | Review with one draft open | Striker's Review screen with a sample draft and its Approve button. | – |
| qs-track | `img/qs-track.{light,dark}.webp` | quick-start, stopping | Send & track with the Pause card | Striker's Send & track screen: today's total, the next send time and the Pause button. | – |

Store-listing images are separate (`../m11-polish-design.md` §5) and not
listed here.
