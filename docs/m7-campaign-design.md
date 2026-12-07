# M7 – Campaign controls and outcomes: design

Status: **proposed 7 Dec 2026**, decisions open (§13: C1–C14).
Covers FR21 (controls), FR24 (protective pause, surfaced), FR25 (status and
recovery), FR26 (exclusions, as far as outcomes touch them), FR27
(outcomes) and NFR21 (clear controls). Builds on M3 (sender, status), M4
(contacts, exclusions) and M6 (batches queued with `addToQueue`).

## Goals

- Pause, resume and cancel are **always one click away** in the extension,
  with the reason the sender is idle and the next send time (NFR21).
- Every queued email has a visible status and, when it didn't go out, a
  reason and the one safe next step: retry, edit, remove, or resolve.
- Nothing in M7 can send an email twice (NFR09) or send content the user
  didn't approve (FR19, NFR17). Limits stay in `shared/limits.ts` (NFR05).
- The user records replies, positive answers, interviews and opt-outs in
  the extension, never by editing the Sheet; opt-outs stop all future
  email to that address (FR27, NFR16).
- Simple numbers per campaign that M8 (cap ramp-up) can rely on.

## 1. What exists today

| Piece | Today | M7 |
| --- | --- | --- |
| pause / resume | sender actions; resume restarts the gap (FR22) | buttons |
| cancel | sender action, by `campaignId` (= batch id) | button per campaign |
| protective pause (FR24) | sender pauses on quota, auth, 3+ bounces in last 20 | explained, with what to do |
| statuses (FR25) | Queue tab: queued, scheduled, sending, sent, failed, skipped, uncertain + `statusReason` | shown per email |
| uncertain | warning in the side panel; fix by editing the Sheet | resolved in the extension |
| exclusions | `addExclusion` skips pending rows | used by opt-out |
| outcomes (FR27) | none | new |
| extension status | read-only `getStatus` block in the side panel | + controls, Campaign page |

The extension never reads the Queue today: `getStatus` returns counts only.

## 2. Where it runs

- **Side panel, "Your sender" block:** the status line (idle reason in
  words, next send time in the user's local time and, when different, the
  recipient's), sent today, and one button: **Pause** or **Resume**.
  Uncertain and failed counts link to the Campaign page. "Open campaigns".
- **Campaign page** (`campaign.html`, full tab like Drafts): the same
  status line and Pause/Resume at the top, then one section per campaign
  (§3), newest first, then the stats (§8).
- The Drafts page, after approval, links to "Follow this campaign".

No background polling: extension permissions stay `storage` + `sidePanel`
(no `alarms`), so status refreshes only while a page is open (on open, every
60 s while visible, and after every action). See C12 for alerts.

## 3. Campaign = one approved batch

`campaignId` is the batch id (M6). The Campaign page groups Queue rows by
`campaignId`; the name and date come from the local `draftBatches` index
(fallback: "Campaign of <approvedAt>"), so a campaign queued from another
browser still shows. Per campaign: progress ("12 of 30 sent · 1 failed ·
2 skipped · next at 14:05"), **Cancel campaign** (confirmation: "Skip the
N emails not sent yet? Sent emails stay sent."), and the email list.

Pause/resume stays **account-wide** (C1): the gap and daily cap are per
account (FR22), so one pause stops everything; Cancel is per campaign.

## 4. Per-email status (FR25)

One row per email: recipient (name from the batch when known), company,
subject, status, time (scheduled / sent / last attempt) and reason.

| Status | Shown as | Reason shown | Actions |
| --- | --- | --- | --- |
| queued | Queued | – | Edit, Remove |
| scheduled | Next (time) | – | Edit, Remove |
| sending | Sending… | – | none (wait) |
| sent | Sent (time) | "found in Sent" when recovered | Outcomes (§7) |
| failed | Failed | plain-language reason (table below) | Retry (when safe), Remove |
| skipped | Skipped | reason | Restore (only cancelled/removed, C6) |
| uncertain | Check needed | why | Resolve (§6) |

Reasons in words (from `STATUS_REASONS` and the SendLog code): "Gmail said
the address is invalid", "Gmail had temporary errors 3 times", "Your
do-not-contact list", "Not in DEV_ALLOWLIST (DEV_MODE)", "Edited in the
Sheet after approval", "Cancelled", "Removed by you", and so on. "Sent"
always carries the FR25 note: accepted by Google, not proof of delivery.

**Retry failed** (FR25): allowed for `temporary errors: retries exhausted`;
the row goes back to `queued` with a fresh attempt budget, and the sender
**always checks Gmail Sent first** before sending a retried row (today it
does so only from the second attempt, by count). Not offered for an invalid
recipient: the address was approved as is, so the fix is to correct the
contact and draft again (C5).

## 5. Edit or remove a queued email

- **Remove** (the "undo"): queued/scheduled → `skipped`, reason
  `removed by user`. Instant; the sender re-checks the status under its
  lock, so a row that started sending can't be removed (the reply says so).
- **Edit** subject and body, only while queued or scheduled. The edit
  screen runs the same checks as review (`checkDraft`: placeholders,
  links, wrong name, opt-out line, Sheets error values) and is treated as a
  **re-approval of that one email** (FR19): the sender stores the new text
  with a new `contentHash` and `approvedAt`, logs `edited` in SendLog, and
  re-runs its own `addToQueue` checks (opt-out line, exclusions, DEV_MODE).
  The recipient can't be edited (C4). The local batch copy is updated too.
- Editing in the Sheet stays blocked as today (`content_changed`).

## 6. Resolving uncertain rows (NFR09)

"Check needed" opens a panel for that email:
1. **Check Gmail Sent again** (sender searches Sent for the recipient and
   subject since approval). Found → "It went out at 10:14" and **Mark
   sent**, prefilled.
2. Not found → explanation that Sent can lag and that a message may still
   have gone out, then **Mark sent** (I checked, it went out) or **Mark not
   sent** (→ `skipped`, reason `resolved: not sent`).
3. No "send again" in M7 (C7): to contact them again, draft a new email.

Every resolution is logged in SendLog (`resolved_sent` / `resolved_skipped`)
so the history shows the user decided, not the sender.

## 7. Outcomes per contact (FR27)

Marked on a sent email's row (and later from Contacts): **Replied**,
**Positive**, **Interview**, **Opted out**, plus **Bounced** (§8).

- Kept per **recipient address** (normalized), with the campaign where it
  was marked; one contact can have several (replied + positive).
- **Implied outcomes** (C8): Positive implies Replied; Interview implies
  Positive and Replied. Unmarking a higher one leaves the lower ones.
- **Opted out** → `addExclusion(address)` at once, which also skips any of
  their pending emails in every campaign. Confirmation names that effect.
  Unmarking opted out removes the outcome but **not** the exclusion (C9);
  the exclusion is removed only in the Sheet, on purpose.
- Stored in the **Sheet**, new **Outcomes** tab (C2): `timestamp`, `to`,
  `campaignId`, `outcome`, `action` (add/remove), `source` (user/auto).
  Append-only, so the history is never lost; the current state is the last
  action per address and outcome. Reasons: survives a browser reset, is
  readable by the sender for M8 (warm notes must skip contacts who replied,
  opted out or bounced) and for the cap ramp-up.

## 8. Bounces and stats

**Bounces:** the sender already reads mailer-daemon messages (last 7 days)
for FR24. In M7, when the Campaign page loads, the sender matches those
against sent recipients and records new ones as `bounced` (source `auto`)
in Outcomes, so they stay counted after the 7-day search window. The user
can also mark Bounced by hand. A bounced address is added to exclusions
(C10).

**Stats**, per campaign and in total:

| Sent | Replies | Positive | Interviews | Opt-outs | Bounces |
| --- | --- | --- | --- | --- | --- |
| count | count · % of sent | … | … | … | count · % of sent |

Rates are of sent emails; a contact counts once per outcome. Replies are
whatever the user marked (reply detection is FR28, deferred), and the page
says so. No charts in M7.

## 9. Protective pause and errors (FR24, NFR21)

The pause reason is shown with what to do:
- **user:** "Paused by you." → Resume.
- **quota:** "Gmail's sending limit was hit. Resume tomorrow, or after
  checking Gmail." Resume asks to confirm.
- **auth:** "The sender lost permission." → link to re-authorize (the M3
  help text); Resume disabled while `needsAuthorization`.
- **bounces:** "3 of your last 20 emails bounced." → list of the bounced
  addresses, "Mark them bounced" (§8), and Resume only after confirming
  "I checked these addresses" (resume already resets the bounce count).

Sender errors (`busy`, timeout, `unauthorized`, old version) use the
existing `utils/sender.ts` messages. All buttons are real `<button>`s with
labels; status changes are announced with `role="status"`.

## 10. Sender changes (1.4.0)

New actions, all behind the secret and the script lock (except reads):

| Action | Does |
| --- | --- |
| `listQueue` (read, no lock) | rows without bodies: id, campaignId, batchId, to, subject, status, reason, attempts, scheduledAt, sentAt, updatedAt; plus outcomes |
| `getQueueItem` (read) | one row with its body, for Edit and preview |
| `removeQueued` | queued/scheduled → skipped `removed by user` |
| `restoreQueued` | skipped (cancelled / removed by user) → queued, after exclusion and DEV_MODE checks |
| `editQueued` | new subject/body, re-checked, new hash and `approvedAt`, SendLog `edited` |
| `retryFailed` | failed (retries exhausted) → queued, `checkSentFirst` |
| `checkSent` | Gmail Sent search for one row; read-only |
| `resolveUncertain` | uncertain → sent or skipped, SendLog `resolved_*` |
| `recordOutcome` | appends to Outcomes; opt-out and bounced also add an exclusion |
| `syncBounces` | records new auto bounces (called with `listQueue`) |

Queue gains no columns. Outcomes is a new tab, created when missing, as
the sheet setup already does for the other tabs. `getStatus` is unchanged
(its counts already include failed and uncertain). `tests/gas/` gets the new
behaviour as named `INTENDED_FIXES`, or the reference is replaced after
deploying 1.4.0. The extension shows "Update your sender to 1.4.0" on the
Campaign page when older, and keeps the side panel's Pause/Resume working
with 1.3.0 (those actions exist).

## 11. Storage and privacy

- Sheet: Outcomes tab (addresses and outcomes only; no message text).
- Browser: nothing new kept; the Campaign page holds the Queue list in
  memory. `docs/data.md` gains the Outcomes tab.
- Logs: ids and codes only, never bodies or full addresses (NFR12; the
  sender already masks).

## 12. Tests

- Sender logic (pure): remove/restore/edit/retry/resolve state rules, the
  "sending can't be changed" race, edit re-checks, outcome folding (last
  action wins, implied outcomes), bounce matching to Outcomes once.
- Web app: each action's validation, lock, secret, unknown ids.
- Extension: side-panel Pause/Resume, Campaign page grouping, status
  words, every action's confirmation, stats, old-sender notice, keyboard.
- Live (DEV_MODE, `scripts/live-test.mjs`): pause/resume/cancel, edit a
  queued email and receive the edited text, remove, resolve a forced
  uncertain row, mark opted out → exclusion → pending row skipped.

## 13. Decisions to make

- **C1 – Pause scope:** account-wide pause (recommended; matches the
  per-account gap and cap) vs per-campaign pause (sender change, more UI).
- **C2 – Where outcomes live:** Sheet Outcomes tab (recommended: durable,
  sender can use it in M8) vs `chrome.storage.local` only.
- **C3 – Campaign page:** new full tab (recommended) vs a section on the
  Drafts page.
- **C4 – Edit scope:** subject and body only; recipient never (recommended)
  vs allowing a corrected address (would bypass the contact checks).
- **C5 – Retry an invalid recipient:** not offered; redraft instead
  (recommended) vs retry as is.
- **C6 – Restore:** allow restoring cancelled / removed emails while the
  campaign exists (recommended) vs removal is final.
- **C7 – Uncertain:** mark sent / mark not sent only (recommended) vs also
  "send again" after a Sent check finds nothing (small duplicate risk).
- **C8 – Implied outcomes:** Interview ⇒ Positive ⇒ Replied (recommended)
  vs independent flags.
- **C9 – Unmarking an opt-out:** removes the outcome, keeps the exclusion
  (recommended) vs removes both.
- **C10 – Bounced addresses:** auto-recorded and added to exclusions
  (recommended) vs recorded only.
- **C11 – Opt-out scope:** the address only (recommended) vs offering the
  whole @domain.
- **C12 – Alerts on protective pause:** shown when a Striker page is open,
  plus the extension icon badge when the side panel has seen it
  (recommended; no new permission) vs also an email to yourself from the
  sender (counts toward Gmail's daily quota, not the 40 cap).
- **C13 – Refresh:** every 60 s while a page is visible (recommended) vs
  manual "Refresh" only.
- **C14 – Remove vs cancel wording:** "Remove" for one email, "Cancel
  campaign" for all pending in a campaign (recommended).

## 14. Plan

1. Sender 1.4.0 logic + actions (`listQueue`, `getQueueItem`,
   remove/restore/edit/retry, `checkSent`, `resolveUncertain`), tests,
   equivalence entries.
2. Outcomes tab, `recordOutcome`, `syncBounces`, opt-out/bounce →
   exclusion.
3. Side panel controls (Pause/Resume, reason, next send, links).
4. Campaign page: campaigns, per-email status, cancel, remove/restore.
5. Edit queued email (re-approval checks), retry failed, resolve uncertain.
6. Outcomes UI and stats; `docs/data.md`.
7. Deploy 1.4.0 to the test Sheet; live run with DEV_MODE on.
