# Striker roadmap

Status labels: **done**, **in progress**, **planned**.

## M0 – Scaffold · done

WXT + React + TypeScript + Vitest extension with `storage` and `sidePanel`
permissions only. Shared modules: `limits.ts` (40/day max and default, random
5–6 minute gap, never under 5, Mon–Fri 09:00–17:00), `optout.ts`,
`textSafety.ts`. MIT licence, `.gitignore`, `CLAUDE.md`.

## M1 – Options page · done

Gemini API key (stored only in `chrome.storage.local`) with the free-tier
privacy notice and a soft "AIza" format check; daily limit, gap range and
sending window, all clamped to the fixed limits; delete-all.

## M2 – Apps Script sender · done

TypeScript sources in `apps-script/src`, bundled by `npm run build:gas`.
Sheet-backed queue and send log, 1-minute tick, random gap, daily cap,
recipient-time-zone window, dev-mode allowlist, content-hash integrity,
exclusions, error classification and protective pauses, stuck-send recovery,
bounce threshold, secret-protected web app
(`addToQueue`, `pause`, `resume`, `cancel`, `getStatus`, `addExclusion`).

The sources were rebuilt from the deployed bundle (`reference/Code.js`) after
the originals were lost. `npm run build:gas` reproduces it byte for byte, and
`tests/gas/equivalence.test.ts` runs both bundles against a mocked Apps Script
runtime (scripted walkthrough + seeded random walks) and requires identical
results and state after every step.

### M2.1 – Fixes · done (deployed 19 Nov 2026 as version @4)

The only intended differences from `reference/Code.js`; the equivalence test
compares against the reference with exactly these two fixes applied:

- **Cancel:** a missing, blank or non-string `campaignId` is now rejected with
  `invalid_campaign_id` and changes nothing. Before, it cancelled every
  campaign. "Cancel all" is no longer possible through the web app.
- **Bounces:** `bob@x.com` no longer matches `bob@x.com.au` (or any longer
  domain) in a bounce notice, so unrelated bounces can't trigger the
  auto-pause. `<bob@x.com>` and `bob@x.com.` still match.

**Live Google tests:** all passed against version @4
(`scripts/live-test.mjs`; cancel and exclusions 21 Nov, the rest 2 Dec 2026):

- [x] Resume timing (next send waits a fresh 5–6 min gap after resume)
- [x] Cancel per campaign; missing/non-string campaignId rejected (M2.1)
- [x] Exclusions (address and `@domain`; pending rows skipped)
- [x] Interrupted sends: `found_in_sent` recovery
- [x] Interrupted sends: `uncertain` (not found in Sent) held, never retried
- [x] Bounces (3+ of the last 20 sends → auto-pause; resume acknowledges;
      `addr.au`-style lookalikes ignored, M2.1; the lookalike rule is covered
      by the unit and equivalence tests, not the live run)

### M2.2 – Status explains idle time · done

`getStatus` now also returns:

- `idleReason`: why the next tick won't send, or `null` when a send is due.
  One of `paused`, `cap reached`, `nothing queued`, `outside window`,
  `waiting for gap`, computed from the same decision the tick makes.
- `window`: the effective (clamped) window, `{ days, start, end, timeZone }`.
  `timeZone` is FALLBACK_TZ or the Sheet's, used for recipients without a
  known time zone.

This fixes the **WINDOW_END stall**. Once the window closed, the next row
went back to `queued` and `nextSendAt` stayed in the past. Status then looked
stuck: running, rows pending, next send overdue, and no reason given. It
was never a real stall, because sending resumes at the next `WINDOW_START`.
A regression test in `tests/gas/equivalence.test.ts` covers it. The live test
now reads the sender's real window and won't start a live-send test that
`WINDOW_END` would cut off. Equivalence: two more `INTENDED_FIXES` entries.

## M3 – Setup wizard · in progress

FR01: copy Sheet + script, deploy, paste the web app URL into the Settings
tab (`WEBAPP_URL`), paste the connection code into the extension, send a
test email to self. Push extension send settings to the Settings tab.
Design, decisions and plan: `docs/m3-design.md`.

- [x] Step 1: equivalence reference reset to the deployed @5 bundle.
- [x] Step 2: spikes S1/S2; `/exec` URL comes from the `WEBAPP_URL` row.
- [x] Step 3: sender 1.1.1, **deployed 3 Dec 2026** (now
      `reference/Code.js`, `INTENDED_FIXES` empty). `getStatus` adds
      `version`, `sheetTimeZone`, `settings`, `allowlistCount`,
      `needsAuthorization`; `pushSettings`; `sendTestEmail` (owner only,
      3/day, counts toward the cap, outside the window, out of the bounce
      window); `WEBAPP_URL` row and connection code; Show status idle reason
      and warnings; `userinfo.email` scope. Rollout finding: Google's
      granular consent never asked for the new scope (1.1.0 failed
      `test-email` with `internal_error`), so Set up / repair now forces the
      consent prompt (`requireAllScopes`) and missing scopes are reported as
      `needsAuthorization` / `needs_authorization`. Live tests passed against
      1.1.1: `auth-check` (before consent: JSON with
      `needsAuthorization: true`), `m3-status`, `push-settings`, `test-email`.
- [x] Step 4: extension connection. `utils/sender.ts` (POST text/plain,
      20 s timeout, retries only for `getStatus`/`pushSettings`, busy retry,
      `no-cors` probe, §1.4 messages), `utils/connection.ts` (stored
      connection, connect via `getStatus`, `MIN_SENDER_VERSION` 1.1.0),
      options "Your sender" section (connect by code or URL + secret,
      masked details, test, replace, disconnect, update notice), Save pushes
      to the Sheet, and a "Sheet differs" prompt that never overwrites
      silently. Google Workspace web app URLs are accepted.
- [x] Step 5: setup wizard (`entrypoints/setup/`, opened on first
      install; 10 steps incl. 3b, progress saved per step; Connect blocks on
      an old sender or missing scope; pace step pushes only the cap and
      records `startingCap`; test email never retried, unclear failures ask
      to check the inbox) and side-panel status (Finish/Continue setup, then
      status line, sent today, uncertain/authorization/update warnings,
      refresh). Options page links to the wizard until setup is complete.
      The template Sheet id is a build variable (`WXT_TEMPLATE_SHEET_ID`)
      until the release stage; without it the wizard says to copy your own
      Sheet.
- [x] Step 5 fixes from the first live run (3 Dec 2026): a test email
      that timed out but arrived can be confirmed with "It arrived";
      `sendTestEmail` waits 60 s (others 20 s); the wizard has an "I already
      have a connection code" shortcut to Connect; Gemini keys in the newer
      `AQ.` format pass the soft check, and "Test key" makes one model-list
      call (key in a header only, fixed messages, never shown).
- [x] Sender 1.2.0, **deployed 3 Dec 2026** (now `reference/Code.js`,
      `INTENDED_FIXES` empty): `getStatus.lastTestEmailAt`; the wizard
      offers "I already received a test email today" when a test email
      went out today in the Sheet's time zone (setup retried after
      `test_limit_reached`). Live `m3-status` passed against 1.2.0.
- [ ] Step 6: live tests, fresh-account run-through.
  - [x] In-browser run on the developer account (4 Dec 2026): rebuilt
        extension, Test key reports "The key works." with an `AQ.` key
        after the diagnosis fix (`a8a08b6`); side panel shows paused state,
        sent today, DEV_MODE and the uncertain warning (5 leftover rows
        from the interrupt tests, resolved by hand in the Queue tab).
  - [ ] Fresh-account run-through of the wizard (§7 Manual).

## Planned

- **M4 – Inputs (FR03–FR08):** CSV import, column mapping and validation;
  in-browser resume extraction (PDF/DOCX) with confirmation; sample-email
  structure; preferences.
  - Contact import (FR03, FR04, FR26) · **in progress:** design drafted
    4 Dec 2026 (`docs/m4-design.md`), awaiting review of decisions D1–D4
    before code. Resume, sample email and preferences follow with their
    own design.
- **M5 – Research (FR09–FR15):** per-site permission requests, public-page
  reader, evidence storage with dates and confidence labels.
- **M6 – Drafting and review (FR16–FR19):** Gemini drafting with match
  explanation, flags for unsupported claims, batch approval.
- **M7 – Campaign controls and outcomes (FR21, FR25–FR27, NFR21):** side-panel
  progress, pause/resume/cancel, retries, outcome tracking, opt-outs to
  exclusions.
- **M8 – Cap ramp-up (NFR07):** raise the daily cap from the starting value
  recorded in M3 only while bounce and opt-out rates stay low. Needs the M7
  outcome data; the exact rule is still to be decided.
- **Deferred (v2):** reply detection and follow-ups (FR28).
