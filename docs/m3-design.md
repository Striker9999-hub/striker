# M3 design: setup wizard and sender connection

Status: **draft, for review**. Design only, no code yet.
Covers FR01 (setup wizard) and the extension ↔ Apps Script connection; touches
FR02, FR23, NFR07, NFR12, NFR14, NFR19, NFR20.

## Goals

- A non-expert gets from "extension installed" to "test email received" in
  about 15 minutes (NFR20).
- The extension can call the user's own sender securely and tell them clearly
  what is wrong when it can't.
- Send settings edited in the extension reach the sender's Settings tab, and
  the extension always shows what the sender actually uses.
- No new extension permissions are declared. No developer server.

Not in M3: campaigns, queue UI, pause/resume/cancel controls (M7); turning
DEV_MODE off from the extension (see "Safety" below).

## 1. Connection

### 1.1 What the extension stores

In `chrome.storage.local`, next to the Gemini key (`utils/settings.ts`):

    sender: { url: string, secret: string, connectedAt: string,
              lastCheck?: { at: string, ok: boolean, version?: string } }
    setupProgress: { step: StepId, completed: StepId[] }

Rules:

- `url` must match `^https://script\.google\.com/macros/s/[A-Za-z0-9_-]{20,}/exec$`.
  Anything else (`/dev` URLs, other hosts, query strings) is refused before any
  request, so the secret can never be posted to the wrong place.
- `secret` must be 64 hex characters. It is only ever sent in a POST body,
  never in a URL, never logged, and shown masked (`••••••••3fa1`) in the UI.
- Delete-all already clears `storage.local`, so it covers both keys (NFR14).

### 1.2 Connection code

The Sheet shows one **connection code** instead of a URL and a secret
separately, so there is one paste and no chance of mixing up two values:

    striker1.<base64url(JSON {"u": url, "s": secret})>

The extension parses it strictly (prefix, base64url, exactly the keys `u` and
`s`, both passing the rules above). A pasted code is data only: a malformed
code produces an error message and nothing else. An "Enter URL and secret
separately" link stays available as a fallback.

### 1.3 Transport

`utils/sender.ts`, used by the options page, wizard and side panel:

    callSender<A extends ApiAction>(action: A, payload?): Promise<SenderResult<A>>

- `fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body, redirect: "follow" })`.
  `text/plain` keeps it a CORS "simple request" (no preflight). Apps Script
  answers through a redirect to `script.googleusercontent.com` with
  `Access-Control-Allow-Origin: *`, so an extension page should be able to read
  the response **without host permissions**.
  **Spike first (S1):** confirm this from a real extension page. If it fails,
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

| What happens | Shown to the user |
| --- | --- |
| URL/secret fails format check | "That isn't a Striker connection code." |
| Network/connect failure after retries | "Couldn't reach Google. Check your connection and try again." |
| HTTP 200 but HTML, not JSON (Google sign-in or "access denied" page) | "The web app isn't open to the extension. In Deploy → Manage deployments, set **Who has access** to **Anyone**." |
| HTTP 404 | "This web app link doesn't exist any more. Copy a new connection code from the Sheet." |
| `unauthorized` | "The secret doesn't match. If you generated a new one, paste the new connection code." |
| `busy` | Retry once after 3 s, then "The sender is busy, try again in a minute." |
| `unknown_action` | "Your sender is older than this extension. Update it." (see §4) |
| `internal_error` | "The sender hit an error. Open the Sheet → Striker → Show status." |

## 2. Sender (Apps Script) changes

All changes keep the "every action checks the secret" rule in
`handleRequest`.

### 2.1 `getStatus` gains fields

    version: string          // sender version, e.g. "1.1.0"
    timeZone: string         // the Sheet's time zone (userTimeZone())
    settings: SendSettings   // effective, already clamped
    allowlistCount: number   // number of DEV_ALLOWLIST entries, not the addresses

The extension uses `getStatus` as its connection test. Older senders without
`version` are reported as "needs update".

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
3. Counts toward `sentToday` (SendLog code `test_email`) and is refused once
   the daily cap is reached. At most 3 test emails a day.
4. Ignores DEV_MODE and the send window, because it only goes to the owner.
   It does not change `nextSendAt`.
5. Returns `{ sentAt, to: "g•••@gmail.com" }` (masked).

**Needs a new OAuth scope:** `https://www.googleapis.com/auth/userinfo.email`
for `getEffectiveUser().getEmail()`. It is non-sensitive, but every existing
copy has to re-authorize once (Striker → Set up / repair). See open question 2.

### 2.4 Sheet menu: connection code

`strikerSetup` already makes the tabs, installs the trigger and shows a new
secret once. Changes:

- It reads `ScriptApp.getService().getUrl()`. If the web app isn't deployed
  yet, it says "Deploy the web app first (step 3 in the extension)" and stops
  before creating the secret.
- Otherwise it shows the **connection code** (§1.2) instead of the bare
  secret, with a Copy hint. It is still shown once. "Generate new secret"
  shows a new code the same way.
- **Spike S2:** confirm that `getService().getUrl()` returns the `/exec` URL
  of the active deployment in a copied, container-bound project.

### 2.5 Equivalence test

Adding fields and actions changes deployed behaviour. Per CLAUDE.md, when M3
is deployed, replace `reference/Code.js` with the M2.1 bundle that is actually
deployed (version @4), clear `INTENDED_FIXES`, and add the M3 changes as new
entries. That stops the fix list from growing across milestones.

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
| 4 | Set up and copy the code | In the Sheet, Striker → Set up. Copies the connection code. | — |
| 5 | Connect | Pastes the code → **Connect**. | Parses the code, calls `getStatus`, shows version, Sheet time zone, DEV_MODE and paused state. Maps errors per §1.4. |
| 6 | Sending pace | Answers "Is this Gmail account new, or rarely used for sending?" Yes → suggested cap 10/day (NFR07), otherwise 40. Can adjust within limits. | `pushSettings`, shows the effective values. |
| 7 | AI key (optional) | Reuses the Gemini key form and free-tier notice from the options page. Can skip. | Format warning only. |
| 8 | Test email | Clicks **Send test email**, then confirms "I got it" or "It didn't arrive". | `sendTestEmail`. "Didn't arrive" leads to a checklist: Spam folder, Sent folder, Show status in the Sheet. |
| 9 | Done | Explains DEV_MODE: while it is on, only allowlisted addresses receive mail, and the user turns it off by hand in the Settings tab when ready. | Marks setup complete. |

The **template** is a Sheet owned by a Striker project account, shared "anyone
with the link can view", with the bound script at a tagged release
(`apps-script/dist` from a git tag). The template holds no user data and is
not a server, so it fits the "developer runs no server" principle. Its ID
lives in one constant, `TEMPLATE_SHEET_ID`.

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
  deployments → Edit → New version), which keeps the URL and secret. A guided
  updater can come later.

## 5. Options page and side panel

- New **Connection** section in options: masked URL id, last check, version,
  **Test connection**, **Replace connection code**, **Disconnect** (removes URL
  and secret from this browser only, and says the Sheet keeps running).
- Saving send settings calls `pushSettings` when connected. When it isn't,
  settings are saved locally and marked "not yet sent to your sender".
- Side panel: "Finish setup" if incomplete, otherwise a one-line status
  (running/paused + reason, sent today/cap, next send). Read-only in M3.

## 6. Safety checklist

- No setting can raise the cap, shorten the gap or widen the window: the
  extension and the sender both clamp (NFR05, NFR17).
- The extension can't turn DEV_MODE off or edit the allowlist in M3, so a
  mistake in the wizard can never mail real contacts.
- The secret goes only to a validated `script.google.com/macros/s/…/exec` URL,
  only in POST bodies, and is never logged (NFR12).
- `sendTestEmail` has a fixed recipient and fixed content.
- Pasted codes and Sheet responses are data, never instructions (NFR15).
- Still no declared permissions beyond `storage` + `sidePanel`. The only
  possible addition is the optional host permission, and only if spike S1
  fails.

## 7. Tests

- **Unit:** connection-code parse/format (valid, wrong prefix, extra keys,
  bad URL, `/dev`, query string, short secret); error mapping (HTML body,
  404, each API error); settings diff for the "Sheet differs" prompt;
  `pushSettings` key whitelist and clamping; `sendTestEmail` cap, 3-per-day
  limit and masking.
- **Equivalence:** the new actions run in the mocked runtime harness.
- **Live** (`scripts/live-test.mjs`): `test-email`, `push-settings` (including
  out-of-range values and an attempt to send `DEV_MODE`), `status` shows
  `version`.
- **Manual:** wizard run on a fresh Google account; then NFR20 with 3–5 people
  (can follow M3, but before store submission).

## 8. Plan

1. Spikes S1 (CORS from an extension page) and S2 (`getService().getUrl()`
   in a copied project).
2. Sender: `getStatus` fields, `pushSettings`, `sendTestEmail`, connection
   code in the menu, `userinfo.email` scope; equivalence update; deploy as a
   new version.
3. Extension: `utils/sender.ts` + connection storage + options Connection
   section.
4. Wizard page and side-panel status.
5. Template Sheet, live tests, fresh-account run-through.

## Open questions

1. **Connection code vs two fields.** Recommended: code, with the two-field
   fallback.
2. **`userinfo.email` scope** for the test email's recipient. The alternative
   is sending to the first DEV_ALLOWLIST entry, which avoids the scope but
   doesn't prove the email lands in the owner's own inbox. Recommended: add the
   scope.
3. **Settings ownership.** Recommended: Sheet is the truth, the extension
   pushes on Save and asks when they differ.
4. **Lower starting cap.** 10/day for new or rarely used accounts is a
   placeholder; the requirements don't fix a number.
5. **Template owner account.** Needs a dedicated Google account for the
   public template and a release process.
