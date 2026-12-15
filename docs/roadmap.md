# Striker roadmap

Status labels: **done**, **in progress**, **planned**.

## M0 – Scaffold · done

WXT + React + TypeScript + Vitest extension with `storage` and `sidePanel`
permissions only. Shared modules: `limits.ts` (40/day max and default, raised to a 70 max on 8 Dec 2026, random
5–6 minute gap, never under 5, Mon–Fri 09:00–17:00), `optout.ts`,
`textSafety.ts`. MIT licence, `.gitignore`, `CLAUDE.md`.

## M1 – Options page · done

Gemini API key (stored only in `chrome.storage.local`) with the free-tier
privacy notice and a soft "AIza" format check; daily limit, gap range and
sending window, all clamped to the fixed limits; delete-all.

## v1 bar (9 Dec 2026): a new user sends 10 good emails in 15 minutes

Feature freeze until this passes (`docs/ux-redesign.md` §10). The core
path is Import CSV → Research & drafts → Review → Send.

The bar: a new user sends 10 good emails within 15 minutes of
installing, without help.

Test it with someone who has never seen Striker. They use a fresh Chrome
profile and a fresh Gmail account, with a CSV of 10 real contacts and a
resume. Start a timer at "Add to Chrome". Nobody explains anything.

- [ ] Setup is done (sender connected, test email received) in ≤ 5 min.
- [ ] Their name, template and signature are saved in ≤ 2 min, using
      the default template.
- [ ] CSV imported without questions in ≤ 1 min. Required columns are
      found automatically, and any problem rows are fixed inline.
- [ ] 10 drafts ready (template + personal line) in ≤ 4 min, with
      provider, quota or depth never mentioned.
- [ ] All 10 reviewed and approved in ≤ 3 min. No email needs a rewrite,
      and every personal line passes the style check.
- [ ] Send started; the first email shows as sent or scheduled.
- [ ] They never opened Settings → Advanced, the docs, or asked for help.
- [ ] Every screen they saw had one sentence saying what to do and one
      main button.
- [ ] Any wait or error said why, and offered the fix right there.

Note any place they hesitated more than 10 seconds: it's a bug.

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

- **8 Dec 2026, setup explanations (UI and docs, no sender change):** 12
  numbered steps with two new ones: "Add the sender script" and "Create
  the tabs" (Striker → Set up / repair once, before pasting WEBAPP_URL,
  because that row only exists after Set up has run). Each step has one or
  two sentences and a "Learn more"; the page also has a Questions section.
  Written out as `docs/setup-guide.md` (screenshot placeholders), linked
  from the README and the setup page. The M11 wizard replaces this page
  later.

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

## M4 – Inputs · done

FR03–FR08. Contact import first (FR03, FR04, FR26; `docs/m4-design.md`,
decisions D1–D4 recorded 5 Dec 2026); then resume extraction (FR05–FR06),
sample email (FR07) and preferences (FR08) with their own design
(`docs/m4-profile-design.md`).

- [x] Step 1: CSV reader (`utils/csv.ts`): comma/semicolon/tab detection,
      quotes and line breaks, BOM, windows-1252 fallback, spreadsheet row
      numbers; 5 MB / 5,000 rows / 2,000-character cells refused with a
      message (D4).
- [x] Step 2: validation (`utils/contactRules.ts`): rejected rows with
      reasons (no email, name or mailto form, several addresses, invalid
      format, noreply, duplicate in file), warnings (no name, no company,
      bad website/profile link, shared mailbox (D3), personal domain, domain
      mismatch, formula characters); addresses never repaired. The email
      format rule moved to `shared/email.ts` so the sender and the import
      apply the same check.
- [x] Step 3: column mapping (`utils/columnMapping.ts`): header names,
      telling words, then email-looking values; one-to-one; remembered per
      header set.
- [x] Step 4: storage (`utils/contacts.ts`): one `storage.local` key per
      list plus an index, atomic writes, quota message; excluded never
      selectable; already-contacted imported unselected (D2).
- [x] Step 5: contacts page (`entrypoints/contacts/`): choose, map,
      preview with filters, import, download rejected rows; lists with
      select and delete; side-panel count and settings link.
- [x] Step 6: sender 1.3.0 `checkContacts` (D1): batches of 500, answers
      only about the addresses asked (excluded, sent, uncertain, queued;
      every Queue row counts), never returns the lists; preview checks
      automatically, lists can be rechecked; partial and older-sender
      states shown.
- [x] Step 7: do-not-contact section (adds via `addExclusion`, marks
      matching stored contacts excluded); `docs/data.md` ("What Striker
      stores", NFR14).
- [x] Sender 1.3.0 **deployed 5 Dec 2026**; live `check-contacts` passed
      (queued and excluded addresses reported, nothing else returned, > 500
      refused, queue unchanged). `reference/Code.js` reset to the live
      bundle (byte-identical to the build), `INTENDED_FIXES` empty.
- [x] Import rules after review (5 Dec 2026): personal addresses are a
      neutral label, not a warning; `Name <addr>` and `mailto:addr` import
      the exact address with a note (name used when name columns are
      empty); addresses stored as written, compared case-insensitively.
- [x] Worldwide time zones (5 Dec 2026): optional Location / City /
      State / Country / Time zone columns; IANA names and place text
      resolved per contact (single-zone countries by name, multi-zone
      countries only via an unambiguous state, province or city, else
      unknown with a reason); per-list default time zone from a searchable
      list (common zones first), `FALLBACK_TZ` stays the last resort;
      preview shows each zone, its source and the local send window; zone
      stored per contact for `recipientTimeZone` (M7).
- [x] In-browser run (5 Dec 2026): 15-row time zone test CSV with list
      default America/New_York; 10 ready, 5 with warnings, 0 rejected,
      9 zones from own columns and 6 on the list default; warnings clear
      for Texas, Australia, Portland, Spain and PST; checked against the
      Sheet. Fixture: `tests/fixtures/test-contacts-timezones.csv` (16 rows,
      expected zones listed in the commit).
- [x] Country-only locations (7 Dec 2026): a location naming only a
      multi-zone country gets its main time zone (Spain → Europe/Madrid,
      USA → America/New_York, …; source `country_main`), labelled in the
      preview "<Country>'s main time zone — add a city to be exact". The
      list default applies only when no country is given; a state or city
      that doesn't settle the zone is still unknown. Contacts imported
      before this keep their stored zone until re-imported.
- Backlog: edit rejected rows directly in the preview (design §Backlog).

Resume, sample email and preferences (FR05–FR08; `docs/m4-profile-design.md`,
decisions P1–P6 and contact-detail removal recorded 6 Dec 2026):

- [x] Settings → Sending days shows Sat and Sun disabled with the FR29 note
      (sending rules unchanged).
- [x] Step 1: resume text in the browser (`utils/resumeText.ts`,
      `docxText.ts`, `pdfText.ts`): own DOCX reader, pdf.js 6.5.438 bundled
      and loaded only on the profile page (P2), paste fallback; 5 MB, 10
      pages, 30,000 characters; scans get "paste instead".
- [x] Step 2: contact details removed before Gemini (`utils/redact.ts`:
      email, phone, street address, date of birth, each listed); Gemini
      structured extraction with the user's key, newest stable Flash model
      the key lists (`utils/gemini.ts`); quote check flags items not in the
      resume or with numbers not in their quote (`utils/profile.ts`, P1).
- [x] Step 3: sample email structure detected locally, tone picked by the
      user, warnings for links, length, opt-out lines, placeholders (P5).
- [x] Step 4: preferences (FR08) and link rules: https only, no shorteners,
      tracking removed; signature must contain your name, at most 1 link
      (P6).
- [x] Step 5: storage (`utils/profileStore.ts`): confirmed profile plus a
      pending draft, sample, preferences, one-time consent (P3); the resume
      file and text are never stored (P4); `docs/data.md` updated.
- [x] Step 6: profile page (`entrypoints/profile/`): removal list and the
      exact text sent, consent, editable profile with flags and "Keep as
      is", confirm blocked until flags are resolved; sample and preferences
      sections; side-panel "Ready to draft" checklist.
- [x] In-browser run (6 Dec 2026) with a real Gemini key: contact details
      removed and listed, Send to Gemini worked, the planted "Nobel Prize"
      line was not added unflagged, confirm worked; sample email greeting,
      closing and call to action detected, greeting shown as
      "Dear {first_name}," (titles dropped, agreed); preferences saved and a
      signature without the user's name refused; side panel shows all three
      done; Sat/Sun greyed out with the FR29 note. Nothing confusing.
      Test resume: `tests/fixtures/test-resume.txt`.

## M5 – Research · done

FR09–FR15 with the quota plan (NFR22). Design: `docs/m5-research-design.md`
(R1–R10 decided 6 Dec 2026, with adjustments to R4, R6 and R8).

- [x] Step 1: company domains and grouping (website column, else work-email
      domain; two-part suffixes; social and job-board sites never used).
- [x] Step 2: site reader: robots.txt, https HTML only, 2 MB / 15 s,
      same-domain redirects, hidden text removed, dates, page picking
      (homepage + up to 5, chosen locally).
- [x] Step 3: per-site access via `optional_host_permissions`; one prompt
      per run, access given back after each company.
- [x] Step 4: identity checks (legal suffixes, case and punctuation
      ignored, shorter form and initials accepted; redirects, parked and
      near-empty sites held) and the local name search.
- [x] Step 5: Gemini batches (4 companies, 12,000 characters each), quote
      and URL checks, labels by page kind and date, one shared daily
      counter (research, drafting, resume) with a budget in Settings.
- [x] Step 6: research storage, statuses (ready, thin, none, held), own
      notes, website overrides, `docs/data.md`.
- [x] Step 7: run orchestration (contact names and emails replaced with
      `[contact]` in page text before it goes to Gemini), Research page
      with estimate, held companies and "Confirm all checked", side-panel
      and contacts-page entry points.
- [x] Fixes from the first Chrome run (6 Dec 2026): Chrome's real error
      shown instead of "access wasn't given"; side panel updates live;
      research requests may take 90 s + 30 s per company, timed-out
      batches are split and a single company retried with shorter text;
      new "Failed — try again" status (stays ticked) instead of "None";
      a retry reuses the pages already read (session memory, no new
      prompt).
- [x] Fixes from the second Chrome run (6 Dec 2026): numbers inside names
      (37signals) no longer drop facts; claims must stay within their
      quote (terms off the page dropped, on the page but not in the quote
      flagged inferred); all facts dropped → one stricter retry, then
      Failed; failed companies ticked after a run; requests per run shown
      by reason; setup's pace step and Options never overwrite the
      Sheet's cap without the user choosing.
- [x] Fixes from the third Chrome run (6 Dec 2026, Tailscale timeouts):
      research on the `flash-lite` model when offered, an output cap per
      company, repeated and scrap lines removed before sending, a
      4,000-character retry after a timeout, model and request times in
      the run summary.
- [x] In-browser run with a real Gemini key on real company sites
      (6 Dec 2026): Chrome's site prompt; Fly.io, Plausible, Linear and
      37signals researched with quotes, links and publish/read dates (an
      undated opening labelled inferred); failed companies stay ticked.
      Not reported in the run: a held company confirmed, a typed website,
      the budget stop (covered by tests).
  - Tailscale: pending a retry after the quota reset (timed out on a slow
    connection; the third-run fixes target it).
- Backlog: read the company's own Greenhouse/Lever job board page
  (M5 only notes "Careers page hosted elsewhere"; R4).

### M5.1 – Find website · done (built 7 Dec 2026; in-browser run pending)

FR31. Design: `docs/m5.1-find-website-design.md` (W1–W9 decided 7 Dec
2026). For companies whose contacts have only personal addresses and no
Website column. No search engines, LinkedIn or Gemini; extension-only.

- [x] Step 1: candidates from the company name (.com, .ai, .io, .co plus
      the country domain from the contact's own location; a name written
      as a domain tried as is; at most 8), common-name list (never looked
      for, W8), exact-match rule.
- [x] Step 2: homepage-only read, finder (identity check per candidate,
      access given back per company), stored results reused for 30 days.
- [x] Step 3 (W7): held companies get the template instead of being left
      out.
- [x] Step 4: Research page (one prompt per run with research, W9; "Found
      websites" list with Confirm all and per-row untick, W2; statuses and
      candidates tried), Settings → "Use exact matches without asking"
      (off, W3), `docs/data.md`.
- [ ] In-browser run with real company names (exact, common, several,
      none; setting on and off).

## M6 – Drafting and review · done (7 Dec 2026)

FR16–FR19 (with FR18 subjects), FR30 template mode with the weak-research
fallback, and the NFR22 quota plan. Design: `docs/m6-drafting-design.md`
(D1–D14 decided 6 Dec 2026).

- [x] Step 1: Template section on the Profile page (subject and body
      templates, placeholders, fallbacks), example subject in the sample
      email, storage, template and subject checks.
- [x] Step 2: body checks and email assembly (greeting, closing,
      signature, opt-out, link limits, sender checks).
- [x] Step 3: routing contacts to AI / template / blocked; batch storage.
- [x] Step 4: Gemini drafting (prompt, schema, connection and claim
      checks, batches by company, quota, timeouts with flash-lite).
- [x] Step 5: Drafts page: generate, estimate, progress, run summary.
- [x] Step 6: review: evidence, flags, accept per flag, edit, regenerate,
      switch to template, skip, retry research later.
- [x] Step 7: batch approval with send-schedule estimate, `addToQueue`,
      side-panel and Research entry points, `docs/data.md`.
- [x] In-browser run, template path (7 Dec 2026, DEV_MODE on): template
      drafts for 3 companies (one switched from AI when the Gemini quota
      ran out), contact without a first name skipped, full email assembly,
      approve → Queue → 3 emails received 5–6 min apart, plain text.
      Fixes from the run: blank line before the signature, clearer "no
      closing" warning, Gemini retries counted and the daily limit learned
      from the refusal.
- [x] In-browser run, AI drafts (7 Dec 2026, DEV_MODE on): 2 drafted (one
      timeout, then split and retried); emails used real research facts and
      profile items, evidence matched, a fake "Re:" subject was blocked,
      approve → Queue worked. Fixes from the run: company names that look
      like domains ("Fly.io", "Linear.app") aren't links when they are the
      contact's company or website; drafts follow the sample's paragraph
      count (prompt, plus a sentence-boundary split as a fallback); Gemini
      is told not to claim familiarity, and review warns when a draft does
      (NFR03).

- [x] Fewer clicks (7 Dec 2026): "Use template for all N unresearched
      companies" with Undo until a batch is created; Settings → Drafting
      "Always use my template for companies that aren't researched" (off);
      in review, tick AI drafts and "Use template instead for N selected
      drafts". Thin, None, Failed and no website still default to the
      template.

- [x] CSV order (7 Dec 2026): the Research, Drafts and Campaign pages list
      companies and contacts in the order of the imported CSVs (lists in
      import order, then row order; a company where its first contact is),
      with an "Order" control: CSV order (default), company name, status.
      New batches are created in CSV order; the Campaign page orders rows by
      each contact's position, and emails it can't match keep the Sheet's
      order, last.

Planning notes kept from before the design:

- **Template mode (FR30)**, planned, not built: the user writes one
  subject and body with `{first_name}`, `{last_name}`, `{company}`,
  `{job_title}` and optional `{personal_line}`; filled per contact from
  the imported list. Contacts missing a used field are flagged, and the
  user picks skip or a fallback per placeholder (e.g. "Hi there,"); a raw
  placeholder is never sent. Same review, batch approval, opt-out line,
  link limits (2 per email, 1 in the signature), daily cap and gap as AI
  drafts. Review warns when many contacts get an identical body and
  suggests filling `{personal_line}`. Needs a design with the rest of M6.
- **Fallback for weak research (FR30):** contacts whose company research
  is Failed, None or Thin get the user's template filled with
  `{first_name}`, `{company}` etc., never the sample email (style guide
  only). Review labels them "Template (research failed/thin)"; per
  contact: use template, retry research later, or skip. Same opt-out
  line, link limits, cap and batch approval.
- **Subjects (FR18):** AI mode drafts a subject per contact from research
  and profile; template mode uses the user's subject template with
  placeholders; both editable in review. Checks: warn above ~60
  characters; refuse fake "Re:"/"Fwd:" prefixes; warn on ALL CAPS words,
  "!!!" and common spam words; flag identical subjects across many
  contacts in one batch. Optional example subject in the sample email
  section, used for style only.
- **Quota budget (NFR22):** the free tier may allow only about 20
  Gemini requests a day, below the 40/day cap. Draft several contacts per
  request; count requests used today (from Gemini's 429 replies and our
  own count, since the API doesn't report remaining quota) and show an
  estimate before and during a batch; when it runs out, offer to finish
  the rest in template mode (FR30) or wait for the reset. Contacts per
  request and the daily budget are set in the M6 design.

## M7 – Campaign controls and outcomes · done (7 Dec 2026)

FR21, FR24–FR27, NFR21. Design: `docs/m7-campaign-design.md` (C1–C14
decided 7 Dec 2026; C11 and C12 changed from the proposal).

- [x] Step 1: sender 1.4.0: listQueue, getQueueItem, checkSent;
      remove / restore / edit / retry / resolve one email; Outcomes tab
      with recordOutcome and syncBounces (opt-outs and bounces excluded);
      the owner pause alert (ALERT_EMAIL). Equivalence via generated
      INTENDED_FIXES until deployed.
- [x] Step 2: (folded into step 1) outcomes and bounce sync in the sender.
- [x] Step 3: side panel Pause/Resume with guidance and confirmations,
      links to the Campaign page, toolbar badge, 60 s refresh.
- [x] Step 4: Campaign page: campaigns with progress and next send,
      per-email status and reasons, Cancel campaign, Remove, Restore.
- [x] Step 5: Edit (re-approval checks, local copy updated), Retry,
      resolve uncertain emails.
- [x] Step 6: outcomes panel (implied levels, opt-out with optional
      @domain), results per campaign and in total, Settings → Pause alerts,
      `docs/data.md`.
- [x] Step 7a: sender 1.4.0 deployed (7 Dec 2026: clasp push, new web app
      version, Set up / repair added ALERT_EMAIL); live-test m7-controls
      passed (list, get, edit refused without opt-out then saved, remove,
      restore, checkSent, outcomes with implied levels, cancel; nothing
      sent). Reference reset to 1.4.0, INTENDED_FIXES empty.
- [x] Step 7b: in-browser run (7 Dec 2026, DEV_MODE on): Campaign page,
      Edit, Remove/Restore, Pause/Resume from the side panel, both emails
      received, opt-out added the address to Exclusions.

## Sender 1.10.0 – quotas and stopping · built 8 Dec 2026, deployed 9 Dec 2026 (with 1.12.0)

Decided 8 Dec 2026 after the quota check (Google allows personal
accounts 100 email recipients a day from scripts and 90 minutes a day of
trigger run time).

- [x] **Rolling cap:** the daily cap counts emails that reached Gmail in
      the last 24 hours, not the calendar day (`countSendsLast24h`);
      getStatus adds `capFreesAt`.
- [x] **Google's limit:** a quota refusal keeps the row queued and holds
      all sending for an hour (`GOOGLE_LIMIT_UNTIL`), with no pause and no
      alert. It then retries after checking Gmail Sent. The status says
      "Google's daily limit reached, continues automatically"; the test
      email answers `google_limit`. `getRemainingDailyQuota()` isn't used,
      because it needs the `script.send_mail` permission.
- [x] **Lighter idle check:** each full run stores the next time anything
      can happen (`logic/wake.ts`: gap, window, cap, Google's hold, stuck
      rows; at most 15 minutes away). Until then a trigger run reads one
      property. Every locked web app action, Set up and the menu Pause /
      Resume clear it. A test shows the send times are identical to
      running in full every minute.
- [x] **QueueArchive:** once a day, sent and cancelled rows older than 14
      days move from Queue to a new tab. Duplicate checks, contact
      checks, listQueue, outcomes, bounces, counts and campaign deletion
      read both tabs; Restore brings an archived cancelled row back.
- [x] **Watchdog:** `lastRunAt` in getStatus. After 30 minutes without a
      run while an email is due, Home, Settings and Show status warn,
      with what to do.
- [x] **Sheet menu:** Striker → Pause sending / Resume sending.
- [x] **Uninstall page:** `docs/guide/stopping.md` opens after the
      extension is removed.
- [x] **GitHub release per sender version** (`sender-v<version>`, Code.js +
      appsscript.json) by `.github/workflows/sender-release.yml`; the
      setup step and the update steps link to it.
- [x] Deployed 9 Dec 2026 as part of sender 1.12.0. Reload the Sheet once
      for the menu.

## Sender 1.11.0 – test of your draft · built 9 Dec 2026, deployed 9 Dec 2026 (with 1.12.0)

- [x] `sendTestEmail` with a subject and body sends that draft to the
      sender's owner only, as "[Test] …", after the same content checks as
      a queued email; the opt-out line is added if missing. Same 3-a-day
      limit, cap and Google-limit hold. Without a payload it's the fixed
      setup test, as before. Review → "Send a test to myself" asks for the
      update on older senders.
- [x] Deployed 9 Dec 2026 as part of sender 1.12.0.

## Sender 1.12.0 – opt-out line optional · built and deployed 9 Dec 2026

- [x] Settings → Your email: "Add an opt-out line to every email" (on by
      default, a spam-report note when off). Emails queued with the line
      off carry `OPT_OUT_OFF` ("-"); the sender stores and hashes it and
      waives the opt-out check for that row only (queue, edit, send, test).
- [x] Deployed 9 Dec 2026 (clasp push, new web app version).
      `reference/Code.js` was this bundle until 1.13.0.

## Sender 1.13.0 – edit without the opt-out line · built and deployed 9 Dec 2026

- [x] Editing a queued email: a missing opt-out line is a warning, not a
      block. Saving asks "Send the email to … without an opt-out line?";
      on yes, `editQueued` gets `optOutLine: OPT_OUT_OFF` and that one row
      is sent exactly as written. Other rows keep their line; the row keeps
      its place in the Queue. Without the marker an edit still needs the line.
- [x] Deployed 9 Dec 2026 (clasp push, new web app version).
      `reference/Code.js` is now this bundle and `INTENDED_FIXES` is empty.

## Sender 1.14.0 – warm weekend notes · built 9 Dec 2026, released with v1.0.0

Rows queued with `window: "weekend"` go only Sat/Sun 10:00–16:00 in the
recipient's zone; see `docs/ux-redesign.md` §11.9. Deploy pending.

## v1.0.0 – first release · 9 Dec 2026

Released on GitHub (extension 1.0.0 zip, sender 1.14.0 files). What works:
research, drafts, review, safe sending, Send now, ready-made emails,
follow-up campaigns and warm weekend notes. Known limits: manual setup,
replies marked by hand, no automatic follow-ups yet. User guide pages
published so far: index, quick start, setup, privacy, stopping.

## M11 easy setup + sender 1.15.1 · built 10 Dec 2026 (for v1.1.0)

- **Sender 1.15.1** (1.15.0 was published with class fields Apps Script
  can't parse; never deployable): Striker → Set up deploys the web app itself through the
  Apps Script API (path A; three new scopes: `script.projects`,
  `script.deployments`, `script.external_request`), or its dialog walks
  through deploying by hand and takes the pasted URL (path B). The dialog's
  **Connect Striker** hands the code to the extension (externally_connectable,
  confirmed in the wizard); the code to copy stays. New actions
  `updateSender` (newer version only, SHA-256 checked, same deployment,
  old code put back on failure) and `undoSenderUpdate`. Class fields are
  lowered in build:gas: Apps Script's parser rejects them.
- **Extension:** welcome page on first install; a 7-step wizard (copy →
  API setting → Set up in your Sheet → AI key → name, signature, opt-out
  line → test email → done) with sketched, annotated screens; one-click
  Update and Undo update in Settings → Your sender; the sender ships inside
  the extension (`public/sender/`, hash pinned in `utils/senderBundle.ts`).
  The manifest `key` pins the id `iecakieblnmcemfmpaklblnbmgmpnaij`
  (left out with `STRIKER_STORE=1`).
- **Template Sheet:** `1KzwM1_kBO2x-q1jUHf8SjN184Zvdva4vif-Zv0-Bl8E`, owned
  by the separate Striker Google account (bound script
  `1OBIqEg2odZwvAssSkV6W_MkA59jB5YQOZ0us6Dy5H7Kl91j9KXP23USE`). Push each new
  sender into it with `clasp push --user striker`. The first template (in
  the personal account) is retired.
- **Sender 1.16.0 (10 Dec 2026):** getStatus reports the Sheet's name and
  link; `renameSheet` names it. Wizard step 1 asks for the name (default
  "Striker"); once connected, a Sheet still called "Copy of Striker" gets
  it (a name the user chose is kept). Settings → Your sender shows "Sheet:
  <name>" with Open and Rename (any name, trimmed, 1–100 characters). A
  rename in Google Sheets shows up on the next check. Already connected:
  install opens nothing; the welcome page and wizard say "You're already set
  up" with "Set up another sender".
- **Simpler setup + sender 1.17.0 (10 Dec 2026):** the wizard is two
  steps plus done: copy the Sheet, then Connect, shown one instruction and
  picture at a time (Set up, Google's warning explained just before it,
  Connect Striker). A handed-over code connects by itself; it asks only
  when it would replace a connected sender. No Sheet name field (the copy
  becomes "Striker"). The AI key, signature and test email moved to the
  Finish setup page (`/finish`), listed on Home until done or hidden. The
  Apps Script API setting is asked for only when Set up finds it off:
  sender 1.17.0's dialog shows Open the setting and Try again
  (`strikerRetryDeploy`), with deploying by hand one click away.
- **Time zones and test mode + sender 1.18.0 (16 Dec 2026, from a
  week-long simulation of the real sender; now
  `tests/gas/simulation.test.ts`: 40 emails, 8 zones incl. unknown,
  minute by minute, every send inside the recipient's window):** new
  Sheets set FALLBACK_TZ to America/New_York (blank still means the
  Sheet's zone; existing Sheets keep theirs). Settings → Sending limits:
  "Time zone for unknown locations" picker, warning when blank. "Remote"
  is recognised (fallback, with a warning; "Remote – Germany" still reads
  Germany); "SF Bay Area", "Bay Area", "Silicon Valley" → Los Angeles.
  Recipients: "Location unknown: will be sent on <zone> hours" per
  contact with a zone picker (saved on the contact, source "chosen").
  Send & track: "Planned about Tue 09:00 New York · 22:00 your time"
  (`utils/plannedSends.ts`, an estimate). Test mode switch in Settings →
  Your sender (asks first, names the Sheet; `setTestMode` changes only
  DEV_MODE, never through pushSettings); after a test email arrives,
  "Turn off test mode and send for real" (asks first).
- **Released v1.1.0** (16 Dec 2026) with sender 1.18.0.
- **Pending:** deploy 1.15.1, then update to 1.16.0 with the one-click Update; share the template; the run on a fresh Google
  account (real screenshots replace the sketches); then v1.1.0.

## Planned: v1.1 and later

Moved to v1.1+ on 9 Dec 2026: **M8** (reply detection and automatic
follow-ups), **M10** (cap ramp-up), the rest of **M11** (setup wizard,
one-click sender update, polish), the in-app **Help panel**, and the
**Chrome Web Store** listing.

- **Sender 1.5.0 (deployed 7 Dec 2026):** every email is
  multipart (the plain text plus a paragraph-only HTML copy, NFR06); the From
  display name is the signature's first line (new Queue column `fromName`);
  the opt-out line is now "If this isn't relevant, just let me know and I
  won't follow up." (the old line is still accepted, NFR16); getStatus
  reports a short hash of its account (`accountId`), and the live bounce
  test runs only from a sender in a separate Google test account
  (`scripts/bounceGuard.mjs`). `reference/Code.js` is now this bundle.

- **Sender 1.9.0 (built 8 Dec 2026, deployed 9 Dec 2026 with 1.12.0; includes 1.6.0–1.8.0):
  daily range, hard maximum 70.** `MAX_DAILY_SENDS` is 70 (was 40).
  Settings has "Emails per day: min / max"; the Sheet keeps `DAILY_SENDS`
  as the max and gains `DAILY_SENDS_MIN` (missing = the max, so existing
  Sheets keep a fixed number). Each day the sender picks a total in the
  range from a seed in Script properties (`DAILY_SEED`) and the date in the
  Sheet's time zone, so it's fixed for the day without being stored; ticks,
  Send now, the test email, pause alerts and getStatus (`dailyCap`) all use
  it. Gap, window, weekdays and the bounce pause are unchanged. Settings
  shows a gentle deliverability note above 30 a day; Send & track says when
  waiting emails won't fit today ("About 12 emails will go tomorrow").
  Behaviour tests: "1.9.0: daily range, hard maximum 70".

- **Sender 1.8.0 (built 8 Dec 2026, never deployed on its own; part of
  1.9.0; includes 1.6.0 and 1.7.0): Send now (FR33).** Send & track has a checkbox on each email not
  sent yet, "Send selected now" and "Send all now". New actions
  `sendNow {ids}` and `undoSendNow {ids}`, and a Queue column `sendNowAt`.
  A marked email skips the recipient's window, the weekday rule and the
  random gap: the first goes on the next tick, never sooner than 5 minutes
  after the last send of any kind; after it the next email (Send now or
  scheduled) waits exactly 5 minutes. Marked emails go first, in Sheet
  order; unselected ones keep their schedule and resume right after. The
  cap, every pre-send check, DEV_MODE and the automatic pauses still apply;
  emails over today's room stay on the normal schedule; refused while
  paused. A mark applies only on the day it was made (Sheet time zone).
  The confirmation says when they'll go, how many stay scheduled, and lists
  recipients for whom it would be outside 08:00–20:00 or a weekend, with
  "Keep these scheduled instead". Marked emails show "Sending now" with
  "Undo Send now". Behaviour tests: "1.8.0: Send now".

- **Sender 1.7.0 (built 8 Dec 2026, never deployed on its own; part of 1.8.0;
  includes 1.6.0):
  editable opt-out line and "Not now".** Profile has an "Opt-out line" field
  under the signature (default "If the timing isn't right, just let me know
  and I'll hold off for now."; never empty; a gentle warning when it doesn't
  seem to say a reply stops further emails). Each queued email carries it
  (`optOutLine`, a new Queue column in the content hash); the sender accepts
  that line or a built-in one (the new default, the 1.5.0 line, the "no
  thanks" line). New outcome `not_now` (implies replied, no exclusion);
  checkContacts reports `notNowAt` and `latestAt`, and the extension applies
  the cooldown (Settings, default 90 days, 30–365): "Not now — can contact
  again on <date>", then one new email if nothing went to them since.
  Behaviour tests: "1.7.0: the user's opt-out line and Not now".

- **Sender 1.6.0 (built 8 Dec 2026, never deployed on its own; part of
  1.7.0): delete a campaign (FR32).** New action `deleteCampaign {campaignId, forgetContacts?}`:
  cancels what still waits, then removes the campaign's Queue rows, its
  SendLog lines (except send lines of the last 7 days, for the cap and the
  bounce pause) and reply-type Outcomes lines of addresses with no row left.
  Emailed addresses go to a new content-free `Contacted` tab (to, status,
  at), which checkContacts and syncBounces read; "forget" keeps none.
  Exclusions are never touched. The extension shows Delete with a
  confirmation dialog on each queued campaign (sender 1.6.0 needed) and on
  a campaign in preparation (local only, = discard). Behaviour tests: "1.6.0:
  deleting a campaign" in `tests/gas/equivalence.test.ts`. An "Archive"
  action doesn't exist yet.

- **M8 – Reply detection and follow-ups (FR28, with FR29), v1.1+, decided:** `docs/m8-followups-design.md` (F1–F16; F9 changed to 3–14
  days, default 3; one second touch per contact: follow-up or warm weekend
  note, §12). Automatic
  "replied" from Striker's own threads (flag only), auto-replies flagged,
  one follow-up per contact as a real reply in the same thread, 3+ days
  later, optional Fridays only, same review, approval, cap, gap and
  window. No new OAuth scope.
  - **Added and decided 8 Dec 2026, not built (§13, R1–R15; answers in
    §14): Reply with resume (FR34).** Draft to whoever replied (contact in
    Cc), no quote, no opt-out line; Profile asks once which Google account
    links open. For a detected reply (marked "Asked
    for your resume" when it seems to ask for one), "Prepare reply with
    resume" creates a Gmail **draft** reply in the same thread: a short
    thank-you from a template you edit in Profile, your signature, and your
    resume PDF attached. Striker never sends it; it links straight to the
    draft and you send it in Gmail. The PDF is uploaded once in Profile
    (Replace, Remove) and kept in a Gmail draft to yourself, so no new
    permission is needed (spike S2 first). First emails, follow-ups and warm
    notes stay plain text with no attachments or images.
  - **Follow-ups from a ready-made CSV, built 9 Dec 2026 before M8**
    (`docs/ux-redesign.md` §11.7): sent as new emails at least 2 business
    days after the first (setting 2–14, 9 Dec 2026); M8 switches them to
    replies in the same thread.
  - **Warm notes, decided 8 Dec 2026:** Sat and Sun 10:00–16:00 in the
    recipient's time zone; a weekend that passes unsent becomes a normal
    follow-up (still one second touch per contact).

- **M9 – UX redesign, in progress:** `docs/m9-ux-design.md`, mockups
  in `docs/mockups/m9/`, decisions U1–U14 decided 7 Dec 2026 (U14: light
  and dark theme). Screens only: one app
  tab with a left menu (Home, Campaigns, Contacts, Profile, Settings), a
  campaign as 4 steps (Contacts → Prepare → Review → Send & track), side
  panel as a small dashboard with one next-step button. No change to logic,
  safety rules or the sender. Built before M8.
  - [x] Step 1: app shell (`app.html`), menu, hash routes, light and dark
        tokens, shared components.
  - [x] Step 2: Settings (grouped) and Profile in the app.
  - [x] Step 3: Contacts (lists as rows, empty state, Start a campaign).
  - [x] Step 4: campaign steps 1–2: Contacts summary; Prepare as one button
        (find websites + research behind one prompt, then batch + drafts).
  - [x] Step 5: Review one at a time (A/E/S/← →), approval on the draft
        (keyed to the approved text), Approve all remaining (U5, U6).
  - [x] Step 6: Send & track: one confirmation queues only approved emails;
        campaign page with summary cards and filters.
  - [x] Step 7: Home and side panel with the next-step rule (§6).
  - [x] Step 8: old pages forward to their routes (U10).
  - [x] Step 9: visual check of the built pages, light and dark (Home, a
        campaign step, Settings, side panel); your in-browser run next.
- **AI providers (after M8), decided 8 Dec 2026, design only (build order
  in §10):**
  `docs/ai-providers-design.md`. Goal: never depend on one provider's free
  plan. Four layers:
  - fewer AI calls: facts by code, one AI job per company;
  - cloud providers: Gemini plus any OpenAI-compatible endpoint, presets,
    "Sign in with OpenRouter", an ordered fallback chain, a "written by"
    chip, per-provider learned limits, Test connection;
  - on device: Chrome's built-in Gemini Nano (WebLLM skipped for now);
  - the template, always.

  Also: provider cards with companies a day and "checked on" dates, kept
  in one data file. Puter.js was considered and skipped. The Gemini
  fallback model `gemini-2.5-flash` (shut down 1 Dec 2026, now routed to
  `gemini-3.5-flash-lite`) was switched to `gemini-3.5-flash-lite` on
  8 Dec 2026 (Q1); the model list keeps picking the newest stable Flash
  (3.8 Flash today). Added a **Connect AI** screen (§11), shared with the
  M11 wizard: Sign in with OpenRouter, Get a Gemini key, AI on this
  computer, and "I have a key". Decisions in §9:
  - one AI step per company, plus an optional "Full AI draft" for top
    targets;
  - `identity` asked at sign-in only;
  - OpenAI and Anthropic presets marked "Paid";
  - no local servers or WebLLM for now;
  - a 5-company drafting-only test bench;
  - no clipboard reading.

- **M11 – Easy setup and polish, v1.1+ for what's left (wizard, updates,
  Help panel, Web Store), decided 8 Dec 2026 (§6):** visual pass and
  must-fix polish **done 8 Dec 2026** as the concise, systematic UI
  (`docs/design-system.md`). That includes the tokens and the shared
  components (Button, Card, Chip, table, Dialog, EmptyState, Field, ⓘ), one
  page layout, about half the words, Test mode wording, no raw error codes,
  the update banner, status chips, the shared Sending card, and all 7 browser
  confirm boxes replaced by a dialog with a focus trap. No sender change.
  Follow-up (8 Dec 2026): the CSV import result and each list's page lead
  to the next step with one primary button, **Start a campaign with this
  list**. It puts only that list in the campaign (your own ticks kept,
  import defaults if none) and opens step 2, Prepare. Other lists are left
  out with their per-contact ticks saved (`ContactList.leftOut`, one rule
  `inCampaign`); unticking a list on the Contacts step does the same. While a campaign is in preparation, the
  button opens that campaign instead.
  User guide planned 8 Dec 2026 (`docs/guide/README.md`): 12 pages, one
  Markdown source for GitHub Pages and the in-app help, where each page
  appears in the app, and a Pages workflow publishing only `docs/guide/`.
  In-app help planned the same day (`docs/guide/in-app-help.md`): a "?"
  Help drawer with the same pages, searchable, opening at the current
  screen; annotated WebP screenshots for steps outside Striker, bundled,
  with alt text and one list with "last checked" dates
  (`docs/guide/screenshots.md`). Built with M11.
  Docs only so far.
  Wizard, sender changes and store material come after M8. Updates never install silently (versions, "what changed",
  hash check, Undo).
  `docs/m11-polish-design.md`. Goal: from install to the first test email
  in under 10 minutes, with no terminal, clasp or code editing.
  - **Setup:** copy the template Sheet; turn on the Apps Script API (one
    Google setting); Striker → Set up deploys the web app itself and hands
    the connection code to the extension. That's path A, which needs two
    new script scopes. Path B, with no new scope, is a manual deploy with
    screenshots.
  - **Wizard:** a 7-step first-run wizard with a check at each step.
  - **Updates:** one-click "Update sender", with the bundle shipped inside
    the extension.
  - **Polish audit:** 10 must-fix and 10 nice-to-have items.
  - **Chrome Web Store:** privacy policy, listing, permission
    justifications and review risks.
  - Questions in §6; build order in §7 (visual pass and spikes E1–E3
    first).

- **M10 – Cap ramp-up (NFR07), v1.1+** (was M8): raise the daily cap from the starting value
  recorded in M3 only while bounce and opt-out rates stay low. Needs the M7
  outcome data; the exact rule is still to be decided.
  - **Warm weekend notes built 9 Dec 2026** (sender 1.14.0, from a
    ready-made CSV, `docs/ux-redesign.md` §11.9). Original backlog item
    (FR29), kept for reference: one warm,
    non-business note per contact whose first email was sent and who hasn't
    bounced, replied (user-marked, FR27), opted out or been excluded; never
    twice. Friday–Sunday daytime in the recipient's time zone (an exception
    to the weekday window for this campaign type only, FR23). Same 40/day
    cap and 5–6 min gap, review and approval first. Drafts use the first
    name and one real researched detail; identical drafts flagged; softer
    opt-out line kept. Needs: saved research (M5), drafting and review
    (M6), outcome tracking (M7), a sender change (new campaign type with
    its own window and a second accepted opt-out line, never-twice check)
    and a design.
- **Deferred (v2):** reply detection and follow-ups (FR28).
