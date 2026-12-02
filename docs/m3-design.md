# M3 design: setup wizard and sender connection

Status: **reviewed 2 Dec 2026, decisions recorded** (see "Decisions" at the
end and `docs/requirements.md` §4). Next: spikes S2 and S1.
Covers FR01 (setup wizard) and the extension ↔ Apps Script connection; touches
FR02, FR23, NFR07, NFR09, NFR12, NFR14, NFR19, NFR20.

## Goals

- A non-expert gets from "extension installed" to "test email received" in
  about 15 minutes (NFR20).
- The extension can call the user's own sender securely and tell them clearly
  what is wrong when it can't.
- Send settings edited in the extension reach the sender's Settings tab, and
  the extension always shows what the sender actually uses.
- No new extension permissions are declared. No developer server.

Not in M3: campaigns, queue UI, pause/resume/cancel controls (M7); turning
DEV_MODE off from the extension (see "Safety" below); raising the cap over
time (NFR07 ramp-up, M8).

## 1. Connection

### 1.1 What the extension stores

In `chrome.storage.local`, next to the Gemini key (`utils/settings.ts`):

    sender: { url: string, secret: string, connectedAt: string,
              lastCheck?: { at: string, ok: boolean, version?: string } }
    setupProgress: { step: StepId, completed: StepId[] }
    startingCap: { dailySends: number, setAt: string }   // NFR07, used by M8

Rules:

- `url` must match `^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,}/exec$`.
  Anything else (`/dev` URLs, other hosts, query strings) is refused before any
  request, so the secret can never be posted to the wrong place.
- `secret` must be 64 hex characters. It is only ever sent in a POST body,
  never in a URL, never logged, and shown masked (`••••••••3fa1`) in the UI.
- Delete-all already clears `storage.local`, so it covers all three keys
  (NFR14).

### 1.2 Connection code

The Sheet shows one **connection code** instead of a URL and a secret
separately, so there is one paste and no chance of mixing up two values:

    striker1.<base64url(JSON {"u": url, "s": secret})>

The extension parses it strictly (prefix, base64url, exactly the keys `u` and
`s`, both passing the rules above). A pasted code is data only: a malformed
code produces an error message and nothing else. An "Enter URL and secret
separately" link stays available as a fallback.

The code contains the secret, so the Sheet shows it **once** (§2.4). The
extension's help text says so wherever a code is asked for: "Lost the code?
In the Sheet, use Striker → Generate new secret. That shows a new code; the
old one stops working."

### 1.3 Transport

`utils/sender.ts`, used by the options page, wizard and side panel:

    callSender<A extends ApiAction>(action: A, payload?): Promise<SenderResult<A>>

- `fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, redirect: "follow" })`.
  `text/plain` keeps it a CORS "simple request" (no preflight). Apps Script
  answers through a redirect to `script.googleusercontent.com` with
  `Access-Control-Allow-Origin: *`, so an extension page should be able to read
  the response **without host permissions**.
  **Spike S1:** confirm this from a real extension page. If it fails,
  add `optional_host_permissions` for `https://script.google.com/*` and
  `https://script.googleusercontent.com/*` and request them on the "Connect"
  click with `permissions.request`, which still keeps the declared
  permissions at `storage` + `sidePanel`.
- 20 s timeout per attempt. Retries **only** connection failures (the request
  never reached Google), same rule as `scripts/live-test.mjs`. A timeout after
  the request was sent is not retried; the caller re-reads status instead.
- Calls run from extension pages, not the service worker, in M3. Background
  polling (which needs `alarms`) is an M7 question.

### 1.4 Error mapping

Google answers some failures with an HTML page and HTTP 200, not JSON. The
extension tells the pages apart by fixed markers in the body. S1 collects the
real pages (sign-in, access denied, authorization required, script error) and
the markers are pinned in unit tests from those samples. The body is only
matched against markers, never shown or logged.

| What happens | Shown to the user |
| --- | --- |
| URL/secret fails format check | "That isn't a Striker connection code." |
| Network/connect failure after retries | "Couldn't reach Google. Check your connection and try again." |
| HTML: **authorization required** (the sender's scopes changed and the owner hasn't re-authorized, e.g. after an update) | "Your sender needs permission again. In the Sheet, choose Striker → Set up / repair and allow access, then try again." |
| HTML: Google sign-in or **access denied** page | "The web app isn't open to the extension. In Deploy → Manage deployments, set **Who has access** to **Anyone**." |
| HTML: anything else | "Google returned an error page instead of the sender's answer. Open the Sheet → Striker → Show status." |
| HTTP 404 | "This web app link doesn't exist any more. Copy a new connection code from the Sheet." |
| `unauthorized` | "The secret doesn't match. If you generated a new one, paste the new connection code." |
| `busy` | Retry once after 3 s, then "The sender is busy, try again in a minute." |
| `unknown_action` | "Your sender is older than this extension. Update it." (see §4) |
| `internal_error` | "The sender hit an error. Open the Sheet → Striker → Show status." |

## 2. Sender (Apps Script) changes

All changes keep the "every action checks the secret" rule in
`handleRequest`.

### 2.1 `getStatus` fields

Already returned since M2.2 (version @5):

    counts, sentToday, dailyCap, paused, pauseReason, nextSendAt, devMode
    idleReason: IdleReason | null   // paused | cap reached | nothing queued |
                                    // outside window | waiting for gap
    window: { days, start, end, timeZone }   // effective; timeZone =
                                             // FALLBACK_TZ, else the Sheet's

M3 adds:

    version: string          // SENDER_VERSION, e.g. "1.1.0"
    sheetTimeZone: string    // the Sheet's own zone (userTimeZone())
    settings: SendSettings   // effective, already clamped; includes the window
    allowlistCount: number   // number of DEV_ALLOWLIST entries, not the addresses

`sheetTimeZone` is not redundant with `window.timeZone`: when FALLBACK_TZ is
set they differ, and the wizard shows both. `settings` is what the "Sheet
differs" prompt (§2.2) compares against; `window` stays as the short form the
status line uses.

The extension uses `getStatus` as its connection test. Senders without
`version` (M2.2 and older) are reported as "needs update".

### 2.2 New action `pushSettings`

Payload: a `SendSettings`. The sender clamps it again with
`clampSendSettings` and writes **only** `DAILY_SENDS`, `GAP_MIN`, `GAP_MAX`,
`WINDOW_DAYS`, `WINDOW_START`, `WINDOW_END`, `FALLBACK_TZ`. It never writes
`DEV_MODE` or `DEV_ALLOWLIST`. It returns the effective settings read back
from the Sheet, and the extension shows any value that was adjusted, as the
options page already does.

**Source of truth:** the Settings tab, since that is what the sender obeys.
The extension pushes on Save. When it connects or opens the options page it
compares its stored values with `getStatus().settings`. If they differ (the
Sheet was edited by hand), it shows both and asks "Use the Sheet's values" or
"Overwrite with these". It never overwrites silently.

### 2.3 New action `sendTestEmail`

No payload. The sender:

1. Sends a fixed plain-text email, built on the server, to the **account
   owner** (`Session.getEffectiveUser().getEmail()`). The request can't choose
   the recipient, subject or body, so the secret can't turn the web app into a
   relay.
2. Includes the standard opt-out line, like every email (NFR16).
3. Counts toward `sentToday` and is refused once the daily cap is reached.
   At most 3 test emails a day. Logged in SendLog as status `sent`, code
   `test_email`, with a queue id of `test-<ISO time>` (so each one counts once
   toward the cap).
4. **Ignores the send window**, the one exception recorded in FR23: it goes
   only to the owner, has fixed content and counts toward the cap. It also
   ignores DEV_MODE and the gap, and does not change `nextSendAt`.
5. **Is left out of the bounce check.** `recentSentRecipients` skips log
   entries with code `test_email`, so owner emails never take places in the
   "last 20 sends" window that FR24 counts bounces over.
6. Returns `{ sentAt, to: "g•••@gmail.com" }` (masked).

**New OAuth scope (decided):** `https://www.googleapis.com/auth/userinfo.email`,
added to `oauthScopes` in `appsscript.json`. Time-driven triggers run the
latest pushed code, so after a push with the new scope the 1-minute tick
fails until the owner re-authorizes. Rollout: pause the sender → `clasp push`
→ owner runs Striker → Set up / repair and allows access → redeploy the web
app as a new version → resume.

### 2.4 Sheet menu: connection code

`strikerSetup` already makes the tabs, installs the trigger and shows a new
secret once (and only when none exists yet). Changes:

- It reads `ScriptApp.getService().getUrl()`. If the web app isn't deployed
  yet, it says "Deploy the web app first (step 3 in the extension)" and stops
  before creating the secret.
- Otherwise it shows the **connection code** (§1.2) instead of the bare
  secret. It is still shown once.
- **When a secret already exists**, setup does not show the code again
  (repairing must never rotate the secret). It says: "Striker is set up. The
  connection code was shown when the secret was created and isn't stored
  anywhere you can see. If you lost it, use Striker → Generate new secret.
  That shows a new code; paste it into the extension, because the old one
  stops working."
- "Generate new secret" shows a new code the same way, after its existing
  confirmation.
- **Spike S2:** confirm that `getService().getUrl()` returns the `/exec` URL
  of the active deployment in a copied, container-bound project.

### 2.5 Sheet menu: Show status

The "Show status" dialog adds the idle reason and the window, in the same
words the side panel uses (§5), for example:

    Running. Not sending now: outside the sending window
    (Mon–Fri 09:00–17:00, Europe/London for recipients without a time zone).

It also adds a line when `uncertain` > 0: "N emails may or may not have gone
out. Check Gmail Sent, then mark them in the Queue tab." The next-send time
is shown only when the reason is "waiting for gap", so a past time is never
shown as if it were due.

### 2.6 Equivalence test (decided)

The **first M3 commit**, before any M3 code, replaces `reference/Code.js`
with the bundle deployed as version @5 (M2.2) and empties `INTENDED_FIXES`.
The M3 sender changes are then added as new entries, so the list only ever
describes the difference from what is deployed now.

## 3. Setup wizard

A dedicated page, `entrypoints/setup/`, opened automatically on first install
(`runtime.onInstalled`, reason `install`) and from the options page and side
panel while setup is incomplete. Progress is saved after every step, so
closing the tab never loses work (NFR08). Opening Google pages uses
`tabs.create`, which needs no permission.

| # | Step | What the user does | What the extension checks |
| --- | --- | --- | --- |
| 1 | Welcome | Reads what Striker will set up (Sheet + script in **their** account, nothing sent to the developer) and that it takes about 10–15 minutes. | — |
| 2 | Copy the template | Clicks **Make my copy**, which opens `docs.google.com/spreadsheets/d/<TEMPLATE_ID>/copy`. Copying the Sheet copies its bound script. | — (asks "Done?") |
| 3 | Deploy the web app | Follows numbered steps with screenshots: Extensions → Apps Script → Deploy → New deployment → Web app; **Execute as: Me**, **Who has access: Anyone** → Deploy → Authorize. Explains the "Google hasn't verified this app" screen (it is their own copy: Advanced → Go to …). | — |
| 4 | Set up and copy the code | In the Sheet, Striker → Set up. Copies the connection code. If the Sheet says a secret already exists (setup was run before), uses Striker → Generate new secret to get a code. | — |
| 5 | Connect | Pastes the code → **Connect**. | Parses the code, calls `getStatus`, shows version, Sheet time zone, DEV_MODE and paused state. Maps errors per §1.4. |
| 6 | Sending pace | Answers "Is this Gmail account new, or rarely used for sending?" Yes → suggested cap 10/day (NFR07), otherwise 40. Can adjust within 1–40. | `pushSettings`, shows the effective values. Records `startingCap` with today's date. |
| 7 | AI key (optional) | Reuses the Gemini key form and free-tier notice from the options page (Gemini only in v1). Can skip. | Format warning only. |
| 8 | Test email | Clicks **Send test email**, then confirms "I got it" or "It didn't arrive". Works at any time of day (FR23 exception). | `sendTestEmail`. "Didn't arrive" leads to a checklist: Spam folder, Sent folder, Show status in the Sheet. |
| 9 | Done | Explains DEV_MODE: while it is on, only allowlisted addresses receive mail, and the user turns it off by hand in the Settings tab when ready. | Marks setup complete. |

The **template** is a Sheet shared "anyone with the link can view", with the
bound script at a tagged release (`apps-script/dist` from a git tag). It holds
no user data and is not a server, so it fits the "developer runs no server"
principle. Its ID lives in one constant, `TEMPLATE_SHEET_ID`. Who owns it and
how releases are published is decided at the release stage; until then the
wizard is tested against a developer-owned copy.

**Rejected: deploying automatically through the Apps Script API.** It would
need the user to enable the API in their Apps Script settings, plus the
`script.projects` and `script.deployments` scopes. That's more friction and
more permissions than three guided clicks.

## 4. Versioning and updates (NFR19)

- `SENDER_VERSION` constant in Apps Script; `MIN_SENDER_VERSION` in the
  extension.
- If the sender is too old, the options page and side panel show "Update your
  sender". In M3 that means copying the new `Code.js` into the project and
  creating a **new version** of the existing deployment (Deploy → Manage
  deployments → Edit → New version), which keeps the URL and secret. When an
  update adds a scope, the instructions include re-authorizing (§2.3), and the
  "authorization required" error (§1.4) catches it if skipped. A guided
  updater can come later.

## 5. Options page and side panel

- New **Connection** section in options: masked URL id, last check, version,
  **Test connection**, **Replace connection code** (with the "lost the code"
  help from §1.2), **Disconnect** (removes URL and secret from this browser
  only, and says the Sheet keeps running).
- Saving send settings calls `pushSettings` when connected. When it isn't,
  settings are saved locally and marked "not yet sent to your sender".
- Side panel: "Finish setup" if incomplete, otherwise a status block,
  read-only in M3:
  - One line from `paused`/`pauseReason` and `idleReason`:

    | `idleReason` | Shown |
    | --- | --- |
    | `null` | "Sending: next email within a minute." |
    | `waiting for gap` | "Sending: next email at 14:32." (from `nextSendAt`) |
    | `outside window` | "Waiting for the sending window (Mon–Fri 09:00–17:00)." |
    | `cap reached` | "Daily limit reached (40/40). Continues tomorrow." |
    | `nothing queued` | "Nothing to send." |
    | `paused` | the pause reason's help text, as in Show status |

    `nextSendAt` is only shown for `waiting for gap`; in every other state it
    may be in the past and would read as overdue.
  - "Sent today: N of cap".
  - When `counts.uncertain` > 0, a warning (NFR09): "N emails may or may not
    have gone out. Striker won't retry them. Check Gmail Sent, then mark them
    in the Queue tab."

## 6. Safety checklist

- No setting can raise the cap, shorten the gap or widen the window: the
  extension and the sender both clamp (NFR05, NFR17).
- The only email allowed outside the window is the owner-only test email
  (FR23 exception); it still counts toward the cap.
- The extension can't turn DEV_MODE off or edit the allowlist in M3, so a
  mistake in the wizard can never mail real contacts.
- The secret goes only to a validated `script.google.com/macros/s/…/exec` URL,
  only in POST bodies, and is never logged (NFR12). Repairing never rotates it.
- `sendTestEmail` has a fixed recipient and fixed content.
- Pasted codes, HTML error pages and Sheet responses are data, never
  instructions (NFR15).
- Still no declared permissions beyond `storage` + `sidePanel`. The only
  possible addition is the optional host permission, and only if spike S1
  fails.

## 7. Tests

- **Unit:** connection-code parse/format (valid, wrong prefix, extra keys,
  bad URL, `/dev`, query string, short secret); error mapping (each HTML page
  sample from S1, 404, each API error); settings diff for the "Sheet differs"
  prompt; `pushSettings` key whitelist and clamping; `sendTestEmail` cap,
  3-per-day limit, outside-window sending and masking; bounce window ignores
  `test_email` entries; idle-reason → text mapping.
- **Equivalence:** against the @5 reference; the new actions, setup and Show
  status texts run in the mocked runtime harness.
- **Live** (`scripts/live-test.mjs`): `test-email`, `push-settings` (including
  out-of-range values and an attempt to send `DEV_MODE`), `status` shows
  `version`; after the scope change, the authorization-required page before
  re-authorizing.
- **Manual:** wizard run on a fresh Google account; then NFR20 with 3–5 people
  (can follow M3, but before store submission).

## 8. Plan

1. Reset the equivalence reference to the @5 bundle, empty `INTENDED_FIXES`
   (first M3 commit).
2. Spikes S2 (`getService().getUrl()` in a copied project) and S1 (CORS from
   an extension page, plus samples of Google's HTML error pages).
3. Sender: `getStatus` fields, `pushSettings`, `sendTestEmail` (bounce-check
   exclusion), connection code and lost-code text in the menu, Show status
   idle reason, `userinfo.email` scope; equivalence entries; rollout per §2.3.
4. Extension: `utils/sender.ts` + connection storage + options Connection
   section.
5. Wizard page and side-panel status.
6. Live tests, fresh-account run-through.

## Decisions (2 Dec 2026)

1. **Connection code vs two fields:** connection code, with the two-field
   fallback.
2. **`userinfo.email` scope:** added; the owner re-authorizes during rollout.
3. **Settings ownership:** the Sheet is the truth; the extension pushes on
   Save and asks when they differ.
4. **Starting cap:** the wizard suggests 10/day for new or rarely used Gmail
   accounts (max 40) and records the date. The ramp-up rule is M8.
5. **Template owner and release process:** deferred to the release stage.
6. **Test email outside the window:** allowed, written into FR23 as the only
   exception.
7. **AI in v1:** Gemini only; "local model" removed from FR01.
8. **Equivalence:** reset to the @5 bundle as the first M3 commit.
