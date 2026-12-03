# M3 design: setup wizard and sender connection

Status: **reviewed 2 Dec 2026, decisions recorded** (see "Decisions" at the
end and `docs/requirements.md` §4). Spikes done (§9). The sender learns its
`/exec` URL from a `WEBAPP_URL` Settings row the user pastes (§2.4,
decision 11).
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

- `url` must match `^https://script\.google\.com/(macros|a/macros/<domain>)/s/[A-Za-z0-9_-]{20,}/exec$`,
  where the `a/macros/<domain>` form is what Google Workspace accounts get
  (`<domain>`: a DNS name with at least two labels). Decided 3 Dec 2026;
  the legacy `/a/<domain>/macros/s/…` form is not accepted.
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
  `Access-Control-Allow-Origin: *`, so an extension page can read the
  response **without host permissions** (confirmed by S1, §9).
- 20 s timeout per attempt (60 s for `sendTestEmail`: a cold start plus the
  send can exceed 20 s, and the email may still go out after a timeout, so
  the wizard asks the user to check their inbox and offers "It arrived").
  In the browser a failed `fetch` is a bare `TypeError`: a page can't tell "never reached Google" from "Google answered
  with a page CORS hides" (S1). So the retry rule is per action:
  - `getStatus` and `pushSettings` repeat safely and are retried
    automatically (up to 3 attempts, 2 s then 5 s apart).
  - `sendTestEmail` is **never** retried. After a failure or timeout the
    extension re-reads `getStatus` and tells the user to check their inbox
    before sending another (the 3-per-day limit also caps repeats).
- Calls run from extension pages, not the service worker, in M3. Background
  polling (which needs `alarms`) is an M7 question.

### 1.4 Error mapping

Google's own error pages carry no CORS header, so an extension page can't
read them: `fetch` throws the same `TypeError` as when offline. S1 showed
this for the unknown-deployment 404; the sign-in and access-denied pages
are assumed to behave the same.

**A scope added by an update does not produce a Google page** (seen live
on 3 Dec 2026 with `userinfo.email`). Google's granular consent lets the
web app run with only some scopes granted: the new deployment answered
`getStatus` with normal JSON, and only the call that needed the missing
scope (`Session.getEffectiveUser()`) threw, which first surfaced as
`internal_error`. Neither Set up / repair nor running `strikerSetup` from
the editor asked for the scope. So since 1.1.1: `getStatus` reports
`needsAuthorization` (from `ScriptApp.getAuthorizationInfo(FULL)`), and the
options page, side panel and Show status then say "Open the Sheet → Striker
→ Set up / repair and allow access"; actions that need a missing scope
return `needs_authorization`; and Set up / repair calls
`ScriptApp.requireAllScopes(FULL)` first, which makes Google show its
consent prompt (§2.3).

Decided: no
host permission to read them. Instead, after a `TypeError` the extension
sends one `fetch(url, { mode: "no-cors" })`. That resolves (with an opaque
response) when Google is reachable and throws when it isn't, which separates
"offline" from "Google answered with a page we can't read". Nothing from the
response is read, shown or logged.

| What happens | Shown to the user |
| --- | --- |
| URL/secret fails format check | "That isn't a Striker connection code." |
| `TypeError`, and the `no-cors` probe also fails | "Couldn't reach Google. Check your connection and try again." |
| `TypeError`, but the `no-cors` probe succeeds | "Google answered, but not with your sender's reply. Check, in this order:" then a checklist: (1) In Apps Script → Deploy → Manage deployments, the web app is active and **Who has access** is **Anyone**. (2) The link is that deployment's `/exec` link; if you made a new deployment, copy a new connection code. (3) If you updated the sender, open the Sheet → Striker → Set up / repair and allow access again. |
| `unauthorized` | "The secret doesn't match. If you generated a new one, paste the new connection code." |
| `busy` | Retry once after 3 s (`getStatus`/`pushSettings` only), then "The sender is busy, try again in a minute." |
| `unknown_action` | "Your sender is older than this extension. Update it." (see §4) |
| `needs_authorization` (or `getStatus().needsAuthorization`) | "Your sender needs a Google permission you haven't granted yet. Open the Sheet → Striker → Set up / repair and allow access, then try again." |
| `internal_error` | "The sender hit an error. Open the Sheet → Striker → Show status." |
| Readable reply that isn't JSON (not seen in S1; defensive) | Same checklist as the `no-cors` row. |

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

1.2.0 adds:

    lastTestEmailAt: string | null   // latest SendLog test_email row with
                                     // status "sent"; never an uncertain one

The wizard compares it with today in `sheetTimeZone` (the day the 3-a-day
test limit counts by). When a test email went out today it offers "I
already received a test email today", so a user who retries setup on the
same day after hitting `test_limit_reached` isn't stuck. It also shows up
after a timed-out test email that the sender did log as sent. Older senders
omit the field; the wizard then offers only the existing buttons.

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
options page already does. A payload that isn't an object returns
`invalid_settings` and writes nothing.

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
   `test_email`, with a queue id of `test-<ISO time>-<n>`, n = that day's attempt
   number (so each one counts once toward the cap, even two in the same
   millisecond). Logged `sending` before the send and `sent` or
   `uncertain` after it, so an interrupted or failed send still counts.
4. **Ignores the send window**, the one exception recorded in FR23: it goes
   only to the owner, has fixed content and counts toward the cap. It also
   ignores DEV_MODE and the gap, and does not change `nextSendAt`.
5. **Is left out of the bounce check.** `recentSentRecipients` skips log
   entries with code `test_email`, so owner emails never take places in the
   "last 20 sends" window that FR24 counts bounces over.
6. Returns `{ sentAt, to: "g•••@gmail.com" }` (masked).
7. Errors: `needs_authorization` (a scope isn't granted, or reading the
   owner's address threw; checked first, nothing logged or sent),
   `cap_reached`, `test_limit_reached`, `no_owner_email` (Google returned no
   address for the owner) and `send_failed` (Gmail threw; logged
   `uncertain`, never retried). The extension maps them in step 4.

**New OAuth scope (decided):** `https://www.googleapis.com/auth/userinfo.email`,
added to `oauthScopes` in `appsscript.json`.

**What actually happens when an update adds a scope (3 Dec 2026):** with
granular consent nothing stops working at once and Google asks for nothing.
Code that doesn't use the new scope (the tick, `getStatus`, setup) keeps
running; only calls that need it throw. Google doesn't prompt on its own,
neither from the menu nor from the editor. Hence, since 1.1.1:

- Set up / repair starts with `ScriptApp.requireAllScopes(FULL)`. When a
  scope is missing, that ends the run and shows Google's consent prompt;
  once the owner allows access, running Set up / repair again completes.
- `getStatus().needsAuthorization` and Show status tell the owner to do
  that; `sendTestEmail` returns `needs_authorization` instead of failing.

Rollout: pause the sender → `clasp push` → new web-app version → owner runs
Striker → Set up / repair, allows access in Google's prompt, runs Set up /
repair again → `getStatus` shows `needsAuthorization: false` → resume.

### 2.4 Sheet menu: connection code

`strikerSetup` already makes the tabs, installs the trigger and shows a new
secret once (and only when none exists yet). Changes:

- **URL source (decided, S2):** a new Settings row, `WEBAPP_URL`, empty in
  the template. Set up / repair adds the row (empty) to an existing Settings
  tab that lacks it. Right after deploying, the user copies the deployment's
  web app URL and pastes it there. The sender never reads `getUrl()`.
- Setup reads `WEBAPP_URL`, trims it and validates it with the §1.1 rule
  (`https://script.google.com/macros/s/<id>/exec`, or the Workspace
  form `…/a/macros/<domain>/s/<id>/exec`; nothing else). If it is
  **empty**, setup stops **before creating the secret** and explains:
  "Paste your web app URL first. In Apps Script, Deploy → Manage
  deployments → select the web app → copy the **Web app URL** (it ends in
  `/exec`). Paste it into the Settings tab, row WEBAPP_URL, then run
  Striker → Set up again." If it is **set but invalid** (a `/dev` URL, a
  library URL, another host, a query string), setup also stops before the
  secret and says what is wrong ("This is the /dev test URL. Use the Web
  app URL from Manage deployments, which ends in /exec.") plus the same
  steps.
- Otherwise it shows the **connection code** (§1.2), built from
  `WEBAPP_URL` and the secret, instead of the bare secret. It is still
  shown once.
- The sender can't check that `WEBAPP_URL` points at itself (a valid URL of
  another or archived deployment passes the format check). The extension
  confirms the code with `getStatus` on **Connect** (wizard step 5,
  Connection section), and a wrong deployment surfaces as the §1.4
  checklist or `unauthorized`.
- `pushSettings` never writes `WEBAPP_URL` (§2.2 whitelist), and `getStatus`
  does not return it.
- The two-field fallback ("Enter URL and secret separately", §1.2) stays.
- **When a secret already exists**, setup does not show the code again
  (repairing must never rotate the secret). It says: "Striker is set up. The
  connection code was shown when the secret was created and isn't stored
  anywhere you can see. If you lost it, use Striker → Generate new secret.
  That shows a new code; paste it into the extension, because the old one
  stops working."
- "Generate new secret" shows a new code the same way, after its existing
  confirmation. With `WEBAPP_URL` empty or invalid it refuses **before**
  rotating the secret, with the same explanation, so the old code keeps
  working.

### 2.5 Sheet menu: Show status

The "Show status" dialog adds the idle reason and the window, in the same
words the side panel uses (§5), for example:

    Running. Not sending now: outside the sending window
    (Mon–Fri 09:00–17:00, Europe/London for recipients without a time zone).

It also adds a line when `uncertain` > 0: "N emails may or may not have gone
out. Check Gmail Sent, then mark them in the Queue tab." The next-send time
is shown only when the reason is "waiting for gap", so a past time is never
shown as if it were due.

When `WEBAPP_URL` is empty or invalid, Show status adds the same
explanation as setup (§2.4): where to find the Web app URL and that it goes
in the Settings tab, row WEBAPP_URL.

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
| 3b | Paste the URL | Copies the **Web app URL** (ends in `/exec`) from the deployment dialog, or later from Deploy → Manage deployments, and pastes it into the Settings tab, row `WEBAPP_URL`. | — |
| 4 | Set up and copy the code | In the Sheet, Striker → Set up (it refuses until `WEBAPP_URL` is valid, §2.4). Copies the connection code. If the Sheet says a secret already exists (setup was run before), uses Striker → Generate new secret to get a code. | — |
| 5 | Connect | Pastes the code → **Connect**. | Parses the code, calls `getStatus`, shows version, Sheet time zone, DEV_MODE and paused state. Maps errors per §1.4. |
| 6 | Sending pace | Answers "Is this Gmail account new, or rarely used for sending?" Yes → suggested cap 10/day (NFR07), otherwise 40. Can adjust within 1–40. | `pushSettings`, shows the effective values. Records `startingCap` with today's date. |
| 7 | AI key (optional) | Reuses the Gemini key form and free-tier notice from the options page (Gemini only in v1). Can skip. | Format warning only. |
| 8 | Test email | Clicks **Send test email**, then confirms "I got it" or "It didn't arrive". After an unclear outcome: "It arrived" or "I checked: it didn't arrive". If a test email went out earlier today (`lastTestEmailAt`, 1.2.0): "I already received a test email today". Works at any time of day (FR23 exception). | `sendTestEmail`. "Didn't arrive" leads to a checklist: Spam folder, Sent folder, Show status in the Sheet. |
| 9 | Done | Explains DEV_MODE: while it is on, only allowlisted addresses receive mail, and the user turns it off by hand in the Settings tab when ready. | Marks setup complete. |

The **template** is a Sheet shared "anyone with the link can view", with the
bound script at a tagged release (`apps-script/dist` from a git tag). It holds
no user data and is not a server, so it fits the "developer runs no server"
principle. Its ID lives in one constant, `TEMPLATE_SHEET_ID` (`utils/setup.ts`), read from the
build variable `WXT_TEMPLATE_SHEET_ID`; without it the copy step tells the
user to copy their own Sheet. Who owns it and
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
  update adds a scope, the instructions include running Set up / repair and
  allowing access (§2.3); if skipped, `needsAuthorization` makes the options
  page and side panel say so. A guided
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
- The secret goes only to a validated `script.google.com/…/s/…/exec` URL,
  only in POST bodies, and is never logged (NFR12). Repairing never rotates it.
- `sendTestEmail` has a fixed recipient and fixed content.
- Pasted codes, HTML error pages and Sheet responses are data, never
  instructions (NFR15).
- Still no declared permissions beyond `storage` + `sidePanel`. The only
  possible addition is the optional host permission, and only if spike S1
  fails.

## 7. Tests

- **Unit:** connection-code parse/format (valid, wrong prefix, extra keys,
  bad URL, `/dev`, query string, short secret); error mapping (`TypeError`
  with and without a reachable `no-cors` probe, each API error); retry policy
  (`sendTestEmail` never retried); settings diff for the "Sheet differs"
  prompt; `pushSettings` key whitelist and clamping; `sendTestEmail` cap,
  3-per-day limit, outside-window sending and masking; bounce window ignores
  `test_email` entries; idle-reason → text mapping; `WEBAPP_URL` validation
  and messages (empty, `/dev`, other host, query string, valid), and that
  setup and Generate new secret create or rotate no secret without a valid
  URL.
- **Equivalence:** against the @5 reference; the new actions, setup and Show
  status texts run in the mocked runtime harness.
- **Live** (`scripts/live-test.mjs`): `test-email`, `push-settings` (including
  out-of-range values and an attempt to send `DEV_MODE`), `status` shows
  `version` and `needsAuthorization`. During the scope rollout (3 Dec 2026)
  the not-yet-authorized sender answered JSON, not a Google page (§1.4);
  `auth-check` documents that.
- **Manual:** wizard run on a fresh Google account; then NFR20 with 3–5 people
  (can follow M3, but before store submission).

## 8. Plan

1. Reset the equivalence reference to the @5 bundle, empty `INTENDED_FIXES`
   (first M3 commit).
2. ~~Spikes S2 and S1~~ done (§9); URL source decided (§2.4, `WEBAPP_URL`).
3. Sender: `getStatus` fields, `pushSettings`, `sendTestEmail` (bounce-check
   exclusion), connection code and lost-code text in the menu, Show status
   idle reason, `userinfo.email` scope; equivalence entries; rollout per §2.3.
4. Extension: `utils/sender.ts` + connection storage + options Connection
   section.
5. Wizard page and side-panel status.
6. Live tests, fresh-account run-through.

## 9. Spike results (2 Dec 2026)

**S1 – CORS from an extension page: passed.** A throwaway MV3 extension
declaring only `storage` + `sidePanel`, loaded into Chrome 158, POSTed
`text/plain` to the live sender (wrong secret on purpose). `fetch` followed
the 302 to `script.googleusercontent.com` and read the JSON
`{"ok":false,"error":"unauthorized"}`. Both hops send
`Access-Control-Allow-Origin: *`. A POST to an unknown deployment id
returns an HTML 404 **without** that header, and in the extension it
surfaced only as `TypeError: Failed to fetch`. That led to the §1.4 and
§1.3 changes.

**S2 – `ScriptApp.getService().getUrl()` in a copied, container-bound
project: failed.** Run from the editor in a copy of the Sheet, it returned
the same `…/dev` URL with `enabled: true` before any deployment existed and
after several web-app deployments were created, edited and archived (3
active, 1 archived at the end). It never returned an `/exec` URL, so the
sender can't build the connection code from it.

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
9. **Unreadable Google error pages:** no host permission; a `no-cors`
   reachability probe plus a checklist (§1.4).
10. **Retries:** only `getStatus` and `pushSettings` retry automatically;
    `sendTestEmail` never does (§1.3).
11. **`/exec` URL source (3 Dec 2026, after S2 failed):** the user pastes
    the web app URL into a new Settings row `WEBAPP_URL` right after
    deploying. The sender validates its format and builds the connection
    code from it plus the secret; when it is empty or invalid, setup and
    Show status explain where to find and paste it, and no secret is
    created or rotated. The extension confirms the code with `getStatus` on
    Connect. The two-field fallback stays (§2.4).
