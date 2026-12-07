# M8 – Reply detection and follow-ups: design

Status: **decided 7 Dec 2026**: F1–F16 as proposed, except F9 (3–14 days,
default 3); plus the warm weekend note as the alternative second touch
(§12, W-decisions). Built after M9. This brings FR28 forward from v2. The cap ramp-up becomes M9
(F16).

## 1. What it does

- **Reply detection (FR28).** The sender checks the Gmail threads of the
  emails Striker sent. When the recipient has replied, it records
  "replied" in the Outcomes tab automatically. Only a flag and a date are
  kept, never the reply's content. Likely auto-replies (out of office,
  "automatic reply") are flagged for the user's review and don't count as
  replies. Bounces are detected as now.
- **Follow-ups.** At most one per contact, sent as a real reply in the
  same Gmail thread as the first email, so the recipient sees the original
  below. Drafts come from a separate follow-up template and go through the
  same review and batch approval. They then send with the same cap, gap,
  window and opt-out line as first emails.
- **Campaign page.** A "Follow-ups due" view lists who is eligible. Replies
  show as "Replied (auto)" or "Replied (marked by you)".

## 2. OAuth scopes: none new

- The sender already holds `https://mail.google.com/` (see
  `apps-script/appsscript.json`). That is the full Gmail scope: read,
  compose, send and modify, which is what Google's permission screen calls
  "Read, compose, send…".
- Reading threads (`GmailApp.getThreadById`, `getMessages`, `getHeader`)
  and sending a reply are both covered by it.
- FR28 was deferred because inbox reading is a "restricted" scope for
  apps that Google must verify. The sender runs in the user's own Apps
  Script project for their own account, so no verification applies, and
  the scope was already granted at setup.
- **The extension's permissions don't change** (`storage` + `sidePanel`).
  The extension never touches Gmail.
- **One manifest change is likely, but no new scope (F2):** enabling the
  **Gmail advanced service** (Gmail API v1) in `appsscript.json`.
  `Gmail.Users.Messages.send` works under the same `mail.google.com`
  scope. A "Set up / repair" run after deploying is still recommended. A
  live spike (§10, S1) confirms that no new consent screen appears.

## 3. Threading: how a follow-up becomes a real reply

- Apps Script's `GmailMessage.reply()` and `GmailThread.reply()` answer the
  *last sender*. On a thread that holds only our own email, that is us, so
  they would mail the user instead of the CEO.
- **Proposed (F2):** send the follow-up through the Gmail API as a raw
  plain-text message with:
  - `To:` the original recipient (from the Queue row, never from the
    request);
  - `Subject: Re: <original subject>`;
  - `In-Reply-To:` and `References:` set to the first email's
    `Message-ID`;
  - the first email's `threadId`.

  Gmail and other mail programs then show it as a reply in the same
  conversation. The original appears below only if we quote it: the
  sender adds the usual "On <date>, <you> wrote:" block with the first
  email's text quoted (F7).
- **Finding the first email's thread:** today's `GmailApp.sendEmail` returns
  nothing. After each send, the sender looks up the message it just sent
  (the same search as `foundInSent`) and stores `threadId` and `messageId`
  (the RFC `Message-ID`) in two new Queue columns. Rows sent before 1.5.0
  are looked up the same way when first needed (F3).
- **The subject can't be faked.** The sender builds `Re: <subject>` itself
  from the first email's row. The extension can't send a subject for a
  follow-up, so the existing refusal of a fake "Re:" stays for every other
  email.

## 4. Reply detection (FR28)

- **What is checked.** Only Queue rows with status `sent` from the last
  30 days (F4), and their own threads (`threadId`). No inbox search.
- **What counts as a reply.** Any message in the thread, dated after our
  email, that is not from the user's own address and not a delivery notice
  (mailer-daemon or postmaster). A colleague or assistant answering in the
  thread counts too. A reply that starts a new thread isn't seen (F5).
- **Auto-replies** are flagged `auto_reply` and not counted. A message is
  an auto-reply when:
  - its headers say so (`Auto-Submitted: auto-replied` or
    `auto-generated`, `X-Autoreply`, `X-Autorespond`, or `Precedence:
    auto_reply` or `bulk`), or
  - its subject starts with a common auto-reply phrase ("Automatic
    reply", "Auto:", "Out of office", "Abwesenheitsnotiz", "Réponse
    automatique", …).

  The Campaign page shows "Auto-reply? Check it" with "It's a real reply"
  and "Ignore".
- **What is stored.** One Outcomes line `replied` (or `auto_reply`) with
  source `auto` and the message date. No content, no subject, and no
  sender other than the contact's own address, which is already in the
  row.
- **When it runs.** Inside the 1-minute tick, at most every 30 minutes,
  and only when no email is due in that tick. It checks at most 50 threads
  per run (oldest check first) and keeps a cursor in Script properties.
  Gmail read quota (20,000 a day on a personal account) is far above
  that.
- **Bounces:** the same as now, by delivery notices. The thread check also
  marks a bounce when a delivery notice lands in the thread.
- **Before every follow-up is sent,** that contact's thread is checked again
  (§6). A reply that arrives after approval stops the follow-up.

## 5. Who is eligible for a follow-up

All of these must hold:

- The first email's status is `sent`.
- It isn't a follow-up itself.
- No follow-up was ever queued for this address (never twice, F8).
- No `replied` (auto or marked), `not_now`, `bounced`, `opted_out` or
  unreviewed `auto_reply` (F6). "Not now" (sender 1.7.0) stops follow-ups
  and warm notes without an exclusion; the contact may get a new first
  email after its cooldown (FR27).
- Not on the do-not-contact list (address or @domain).
- At least **3 days** since the first email was sent (setting, F9: 3 to
  14, default 3; it can't go below 3).
- With **"Fridays only"** on, it is sent only on a Friday in the
  recipient's time zone, inside the usual window (F10).

The sender computes eligibility (`listFollowUps`), because it holds the
Queue, Outcomes and Exclusions. The extension only shows it.

## 6. Sending a follow-up

- **New Queue columns:** `kind` (`first` / `followup`), `parentId` (the
  first email's id), `threadId`, `messageId`, `notBefore` (sent at +
  days).
- **`addToQueue` accepts follow-up rows** with only `parentId`, the body
  and the campaign id. The sender:
  - fills in `to`, the subject (`Re: …`), the time zone and the thread
    from the parent row;
  - refuses a row whose parent isn't eligible;
  - refuses a second follow-up for the same address.
- **Scheduler:**
  - Follow-ups take the same path as first emails: daily cap shared,
    5–6 min random gap, window, DEV_MODE allowlist, opt-out line check,
    content hash.
  - The planner skips rows that aren't due yet (`notBefore`, or not
    Friday with "Fridays only") instead of waiting on them, so first
    emails behind them still go out.
  - Right before sending, it checks the thread again: a reply,
    auto-reply, bounce, opt-out or exclusion skips the follow-up with
    reason `replied` / `bounced` / `excluded`.
- **NFR09 (never send twice):** the "is it in Sent?" check for a stuck or
  retried follow-up looks in its thread for a message dated after the row
  went to `sending`.
- **Sheet edits:** follow-up rows are protected by the content hash, like
  every row.

## 7. Drafting and review (extension)

- **Follow-up template** (Profile page, its own section): subject is fixed
  (`Re: <first subject>`, shown read-only). The body uses `{first_name}`,
  `{company}` and an optional `{personal_line}`, with the same fallback
  rules as the first-email template (FR30). Greeting to closing, then
  Striker adds the signature and opt-out line as for first emails.
- Your own follow-up file stays in `striker-templates/`, which Striker
  never opens; you paste its text into the template field yourself.
- **Optional AI line (F11):** a one-sentence `{personal_line}` referencing
  the first email. The first email's text goes to Gemini with the contact's
  name and address replaced by `[contact]`. That's 1 request per 5
  contacts, counted in the daily budget, and off unless chosen per batch.
- **Campaign page → "Follow-ups due":**
  - The list shows contact, company, the first email's date and when the
    follow-up can go.
  - Below it come the contacts who aren't eligible, with the reason
    (replied, auto-reply to check, bounced, too early, already followed
    up).
  - "Draft follow-ups for N" creates a follow-up batch and opens it on the
    Drafts page.
- **Review and approval:** the same Drafts page and checks, labelled
  "Follow-up", with the original email shown below each draft. A batch
  holds either first emails or follow-ups, never both. Approval queues
  through `addToQueue` with `kind: followup`.
- **Campaign page:** follow-up batches appear as their own campaigns
  ("Follow-ups of 12 Dec"), with the same Cancel, Remove, Restore and Edit
  controls. Each first email's row shows "Follow-up queued / sent".

## 8. Outcomes and stats

- The Outcomes `source` column already says `user` or `auto`. The
  extension shows "Replied (auto)" or "Replied (marked by you)".
- You can remove an automatic mark: it's recorded as removed by you, and
  the automatic check never sets it again for that email.
- `auto_reply` is a new outcome value, not counted in the stats.
- **Stats:** replies counted once per contact whether auto or marked; the
  reply rate after the first email and after the follow-up are shown
  separately.

## 9. Privacy and safety

- No reply content, subjects or other senders' addresses are stored or
  logged (NFR12). Reading is limited to Striker's own threads.
- Follow-ups count toward the same 40/day hard maximum, gap and window
  (NFR05). None of the new settings can raise the cap or shorten the gap.
- Every follow-up has the opt-out line, and an opt-out or exclusion stops
  it, even after approval (NFR16).
- The extension can't choose a follow-up's recipient, thread or subject;
  the sender derives them from the first email's row (NFR15, NFR17).

## 10. Plan

- **S1 (live spike, before building the sender part):** with DEV_MODE on,
  send a first email and a Gmail API reply to your own allowlisted
  address. Check:
  - same thread on both sides;
  - "Re:" subject;
  - In-Reply-To set;
  - no new consent screen after enabling the advanced service;
  - the reply-detection read of that thread.
- **Sender 1.5.0:**
  1. Queue columns and threadId lookup.
  2. Reply detection and the Outcomes `auto` / `auto_reply` values.
  3. `listFollowUps`.
  4. Follow-up rows in `addToQueue`.
  5. Scheduler: due rows, pre-send check, thread send.
- **Extension:**
  1. Follow-up template.
  2. Campaign page "Follow-ups due".
  3. Follow-up batches on the Drafts page.
  4. Replied (auto) / Auto-reply review.
  5. Stats.
  6. `docs/data.md`.
- **Then:** deploy 1.5.0 (`clasp push`, new version, Set up / repair) and
  a live test `m8-followups` (DEV_MODE on, own address only).

## 11. Decisions

| # | Decision | Proposal |
| --- | --- | --- |
| F1 | Scope | No new OAuth scope; the existing `mail.google.com` covers reading threads and sending replies. Extension permissions unchanged. |
| F2 | How a follow-up is sent | Gmail advanced service (`Gmail.Users.Messages.send`) with `threadId`, `In-Reply-To` and `References`, so it's a real reply to the recipient. Not `GmailMessage.reply()`, which would answer ourselves. Confirmed by spike S1 first. |
| F3 | Thread of each first email | Looked up right after sending and stored (`threadId`, `messageId`); rows sent before 1.5.0 are looked up when first needed. First emails keep `GmailApp.sendEmail` (unchanged path). |
| F4 | Which threads are checked | Sent in the last 30 days, every 30 min, 50 threads per run. |
| F5 | What counts as a reply | Any non-self, non-bounce message in our thread after our email (colleagues count). Replies in a new thread aren't detected; you can still mark them. |
| F6 | Auto-replies | Flagged by headers and common subject phrases, not counted, and they hold the follow-up until you choose "It's a real reply" or "Ignore" (Ignore makes them eligible again). |
| F7 | Original below the follow-up | Quoted in the body ("On <date>, <you> wrote:" + "> " lines), like a normal reply, so it shows in every mail program. |
| F8 | One per contact | Never a second follow-up for the same address, including after Cancel, Remove or Skipped. A removed or cancelled follow-up can be restored, not re-drafted. |
| F9 | Wait | **Decided (changed):** "Follow up after N days": 3–14, default 3, never below 3. Counted from the first email's sent time. |
| F10 | Fridays only | Optional setting, off by default: follow-ups send only on Fridays (recipient's time zone), inside the window. |
| F11 | AI line | Optional per batch, off by default: one sentence referencing the first email, with the contact's name and address removed before it goes to Gemini. |
| F12 | Where follow-ups are drafted | "Follow-ups due" on the Campaign page creates a follow-up batch; review and approval on the Drafts page; batches never mix first emails and follow-ups. |
| F13 | Pre-send check | The thread is checked again right before sending; a reply, auto-reply, bounce, opt-out or exclusion skips the follow-up with a reason. |
| F14 | Removing an automatic "replied" | Allowed; recorded as yours, and the automatic check won't set it again for that email. |
| F15 | Stats | Replies counted once per contact; reply rate after the first email and after the follow-up shown separately. |
| F16 | Milestones | **Decided:** reply detection and follow-ups (with the warm weekend note, §12) are M8, built after M9 (UX redesign); cap ramp-up is M10. |

## 12. One second touch: follow-up or warm weekend note (user, 7 Dec 2026)

- **At most one second touch per contact:** either the business follow-up
  or the warm weekend note (FR29), never both. The "never twice" check
  (F8) covers both kinds.
- **Which one:**
  - First email sent on a **Thursday or Friday** (recipient's time zone),
    so the 3-day follow-up would fall on or after the weekend: Striker
    offers the **warm weekend note**. It's sent Saturday or Sunday daytime
    in the recipient's time zone, at least 1 day after the first email.
  - Otherwise: the **normal follow-up**, from day 3 (F9).
- **Same as follow-ups:**
  - eligibility (§5);
  - the pre-send re-check of the thread (F13);
  - review and batch approval;
  - the shared daily cap and the 5–6 min gap;
  - sent as a reply in the same thread.
- **Different:**
  - its own window (Sat and Sun daytime, recipient's time zone; the FR23
    exception for this campaign type only);
  - a separate warm-note template;
  - ~~a softer opt-out line~~ **Decided 7 Dec 2026:** warm notes use the
    same opt-out line as every other email (since sender 1.5.0 that line is
    already soft: "If this isn't relevant, just let me know and I won't
    follow up."). No second wording.
- **"Fridays only" (F10)** applies to business follow-ups only.
- The decisions still open for this part (window hours, what happens when
  a weekend passes unsent) will be listed before the sender part is built.
