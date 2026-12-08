# UX redesign: an easy campaign flow (9 Dec 2026)

AI step 4 (Checker and depth levels, `docs/ai-providers-design.md`) is
paused until this ships. Exception: §8, the research budget and speed
work you asked for.

Status:

- Bugs 1–3 are fixed and pushed (`2098221`, `12d1cba`):
  - re-importing updates existing contacts, and "Company site" maps to
    Website;
  - Review asks inline for a missing first name or offers "Use 'Hello,'";
  - an empty Review explains why there is nothing to approve.
- Everything below is a plan, waiting for your OK.

---

## 1. Rules for every screen

1. **One sentence says what to do now.** Under the title. No second hint.
2. **One main button** (black in Light, white in Dark). Everything else is
   secondary (light grey) or a text link.
3. **Inside the campaign steps, nothing is collapsed.** The same goes for a
   section you are working in.
4. **Only finished setup or profile sections collapse.** Each becomes one
   line, "✓ Resume · Jane Doe, 6 skills  [Edit]". An unfinished one is
   always open.
5. **Gone:** "Expand all / Collapse all" and the remembered open/closed
   state (`components/Section.tsx` localStorage).
6. **"Details" link.** Anything that doesn't help you decide or act on
   this screen moves behind one small "Details" link, or is removed (§7).
7. **Warnings only when something is wrong.** Each one sits at the exact
   spot, with a one-click fix.

## 2. Visual style

Simple, calm and professional. Light is the default; Dark and "Follow
system" are the other choices, set in Settings → Appearance. The choice is
saved and applied before the first paint, so the theme never flashes.

| Token | Light | Dark |
|---|---|---|
| `--bg` (main) | `#FFFFFF` | `#0B0B0C` |
| `--sidebar` | `#F7F7F8` | `#111113` |
| `--card` | `#FFFFFF` | `#151517` |
| `--line` | `#E5E7EB` | `#26262A` |
| `--ink` | `#111111` | `#F5F5F6` |
| `--muted` (labels) | `#6B7280` | `#9CA3AF` |
| Main button | `#111` bg, `#FFF` text | `#FFF` bg, `#111` text |
| Secondary button | `#F3F4F6` bg, `#111` text | `#222226` bg, `#F5F5F6` text |
| Green (done, sent, connected) | `#15803D` | `#4ADE80` |
| Amber (paused, warning) | `#B45309` | `#FBBF24` |
| Red (error) | `#B91C1C` | `#F87171` |
| Nav highlight | `#EDEDEF` | `#1E1E22` |

- Cards have a 12 px radius and a 1 px border, and no shadow; dialogs keep
  one soft shadow.
- Labels are small grey text above their values.
- There is one centred content column, at most 760 px wide. An optional
  details panel sits on the right at 1200 px and wider.
- Icons are thin grey line icons, 1.5 px stroke. Cyan and pink appear only
  in the logo.
- The campaign steps show a thin progress line with the four step names.
- Each status colour has a soft tint as a background. The text on it uses
  the strong colour.
- An automated test (`tests/components/contrast.test.ts`) checks every
  text/background pair at WCAG AA (4.5:1 for text, 3:1 for large text and
  borders of controls), in both themes.
- `docs/design-system.md` gets the new tokens and rule 2 ("main button
  black/white, no cyan/pink accents").

**Checkpoint A:** I apply the tokens first, then screenshot Home, Contacts
import, Review and Settings in Light and Dark with headless Chrome
(`docs/mockups/redesign/*.png`). You see them before any more screens
change.

## 3. Campaign frame: four steps and a sticky footer

```
┌──────────────────────────────────────────────────────────────────────┐
│ Campaign · Jobs in Berlin                                            │
│ ●━━━━━━━━━━━━━━○──────────────○──────────────○                        │
│ Recipients     Write          Review         Send & track             │
│                                                                      │
│ Choose who gets this campaign.                  ← one sentence       │
│                                                                      │
│   …step content, never collapsed…                                    │
│                                                                      │
├──────────────────────────────────────────────────────────────────────┤
│ [← Back]                                    [ Next: Write emails → ] │  sticky
└──────────────────────────────────────────────────────────────────────┘
```

- Every step has its own hash route
  (`#/campaigns/current/recipients|write|review|send`), so the browser's
  Back goes to the previous step. Moving between steps adds a history
  entry; it never replaces one.
- The Next button names what comes next: "Next: Write emails →", "Next:
  Review 12 emails →", "Next: Send 12 emails →".
- When Next can't go yet, the button stays enabled. Clicking it scrolls to
  the exact problem and says what's missing, e.g. "Choose at least one
  recipient". A greyed-out button would explain nothing.
- Step renames: "Contacts" becomes **Recipients** and "Prepare" becomes
  **Write**. Research becomes part of Write (it runs when you choose AI).

## 4. Import: file → map → check → done

A four-step wizard with the same sticky footer.

```
1 File ─── 2 Match columns ─── 3 Check ─── 4 Done

Step 1  Choose a CSV file with your contacts.
  ┌ - - - - - - - - - - - - - - - - - - - - - - ┐
  ╎   Drop a .csv here, or [Choose file]         ╎
  └ - - - - - - - - - - - - - - - - - - - - - - ┘
  Need a starting point? Download the CSV template ↓
  (Email, First name, Last name, Company, Website, Job title, Location)

Step 2  Check that each column went to the right place.
  Your column      First rows                    Goes to
  ───────────────  ────────────────────────────  ────────────────
  E-mail           ann@acme.io, bo@beta.de       [Email ▾]      * required
  First Name       Ann, Bo                       [First name ▾] * required
  Company          Callback, Beta GmbH           [Company ▾]
  Company site     callback.io, beta.de          [Website ▾]
  Notes            met at fair, —                [Don't import ▾]
                                     [← Back]  [Next: Check 48 rows →]

Step 3  Fix the rows marked below, or import without them.
  46 ready · 2 need a fix · 2 contacts will be updated
  ┌──────────────────────────────────────────────────────────────────┐
  │ ⟳ 2 contacts will be updated with this file                      │
  │   ann@acme.io   Company "luxoft" → "Callback"                    │
  │   bo@beta.de    First name blank → "Bo"                          │
  └──────────────────────────────────────────────────────────────────┘
  Row 7   carl@        ⚠ Email isn't complete   [carl@________] [Save]
  Row 12  dana@x.com   ⚠ No first name          [First name___] [Save]
                                                 or [Use "Hello,"]
                       [← Back]  [Next: Import 46, update 2 →]

Step 4  Done. 46 added and 2 updated in "Berlin jobs".
                                   [Start a campaign with this list →]
```

- The template file is a static CSV in `public/`, linked as a download.
- Rows can be fixed inline: you type the value, it is checked again at
  once, and the row moves to "ready".
- The Sheet check (do-not-contact or already contacted) runs on its own.
  Its result is one line, with the rows listed under it.
- Removed: the delimiter and encoding pickers, unless detection failed.
  They move behind Details.
- Removed: the filter chips row. In its place there are the two counts
  that matter, and clicking a count filters the list.

## 5. Campaign steps

### 5.1 Recipients

```
Choose who gets this campaign.
List  [Berlin jobs ▾]   48 contacts · 46 selected
[✓] Ann Lee     Callback      ann@acme.io
[✓] Bo Brandt   Beta GmbH     bo@beta.de
[ ] Carl …      ⚠ already contacted 3 Nov   [Include anyway]
                                     [Next: Write emails →]
```

### 5.2 Write (template or AI)

```
Choose how to write the emails.
( ) Use my template        same email, your fields filled in
(•) Write with AI          researches each company first · ~2 min for 12
    Expected: 12 companies → Gemini 8, Groq 4  (Gemini budget 8 left today)
Template preview for Ann Lee:  "Hi Ann, I saw Callback is hiring…"
                       [← Back]  [Next: Write 12 emails →]
```

While emails are being written, the step shows one progress line, "Writing
7 of 12…", and the button reads "Next: Review 12 emails →" once it's done.

### 5.3 Review: the finished email, exactly as sent

```
Approve each email, or edit it first.            Email 3 of 12   ‹  ›
┌──────────────────────────────────────────────────────────────────────┐
│ To       Ann Lee <ann@acme.io>                                        │
│ Subject  Backend role at Callback                                    │
│ ──────────────────────────────────────────────────────────────────── │
│ Hi Ann,                                                              │
│                                                                      │
│ I saw Callback is growing its payments team…                         │
│ ⚠ "Kubernetes" isn't in your profile.  [It's true, keep it] [Remove] │ ← at the spot
│                                                                      │
│ Best,                                                                │
│ Jane Doe · jane.dev                                                  │
│                                                                      │
│ If you'd rather not hear from me, just reply "no".                   │
└──────────────────────────────────────────────────────────────────────┘
  [Edit]  [Skip]                    Details     [ Approve and next → ]
  Send a test to myself
─────────────────────────────────────────────────────────────────────────
[← Back]                                   [ Next: Send 9 emails → ]
```

- **One preview** shows the greeting, body, signature and opt-out line
  together, rendered from the same `finalBody()` the sender uses.
- **Buttons:** Edit, Skip, Approve, and Previous/Next (‹ ›, also ← →).
  The A, E and S keys stay.
- **Warnings** show only when something is wrong. Each one sits under the
  line it's about and has a one-click fix:
  - unsupported claim: "It's true, keep it" or "Remove sentence";
  - missing first name: an inline field or "Use 'Hello,'";
  - bad subject: "Use suggested subject".
  A must-fix disables Approve, and the warning says why.
- **Details** (one small link) opens a right-side panel. It holds what
  used to be in the main view:
  - evidence and connections, the match, research facts and pages;
  - which template or AI wrote it, the provider and model;
  - Regenerate, Use template instead, Retry research later;
  - the draft state chips.
- **Send a test to myself:** sends this one email to your own address.
  The sender's existing `sendTestEmail` only sends a fixed message, so
  this needs **sender 1.11.0**. The new version takes the subject and body,
  prefixes the subject with "[Test]", and keeps every existing guard: the
  owner's address only, the daily cap, Google's limit hold, and at most a
  few tests a day. It never counts as approved and never touches the
  queue. You redeploy once (the update banner shows how). Until then the
  link says "Needs the latest sender."
- **The recipient list** becomes a slim left rail of names with one dot
  each (green approved, amber must fix, grey to review), shown on wide
  screens only. On narrow screens ‹ › is enough.
- **Approve all remaining** moves to the Details panel's footer as a
  secondary button. It is still one click, but no longer competes with
  Approve.
- When nothing is ready, the bug-3 explanation fills the card instead of
  the preview.

### 5.4 Send & track

```
Send the approved emails.
9 approved · first goes Mon 09:12 · about 9 a day
[ Send 9 emails → ]
Sent 0 · Waiting 9 · Replies 0          (table under it, status chips only)
```

## 6. Settings and Profile (collapse rules)

- Settings is grouped as Sender, Sending limits, AI, Appearance and Data.
- A finished, valid section shows one line with Edit:
  "✓ Sender · connected, v1.10.0  [Edit]".
- Profile shows Resume, Sample email, Template and Preferences the same
  way. The first unfinished one is open; the rest are one line each.

## 7. Audit: what is removed or moved behind "Details"

Rule: if it doesn't help you decide or act on that screen, it goes.

| Screen | Removed | Moved behind Details |
|---|---|---|
| All long pages | Expand all / Collapse all; remembered collapsed state | — |
| Home | Setup progress bar once setup is done; "Numbers" card | Per-campaign counts beyond Sent/Replies |
| Import | Filter chips row; "A valid format doesn't prove the mailbox exists…" paragraph (shown once as a tip) | Delimiter and encoding pickers; Download rejected rows |
| Recipients | Separate "Lists" card (now a dropdown) | List file name and import date |
| Write | "N websites found" section; per-company Chip column | Research progress per company; website finder results |
| Review | Separate subject/body preview *and* "Full email as it will be sent" toggle (merged into one); "Personal line drafted by Gemini…" line; Edited/state tags in the header; "Why this email (evidence)" disclosure; "Drafted by \<model\>"; the progress bar | Evidence, connections, match, facts; provider and model; Regenerate, Use template instead, Retry research later; Approve all remaining; keyboard-shortcut tip |
| Send & track | Repeated test-mode chip on every row (kept once at top) | Queue technical columns (row id, attempts) |
| Settings | Long Learn-more paragraphs (kept as one InfoTip each) | AI provider bench numbers; Check for new AI options |
| Profile | — | Extracted resume raw text; facts list |

As each screen is built I'll check it against the table above and update
the table with what actually changed.

## 8. Research: budget and speed

### 8.1 Where "about 20 a day" comes from

- The default is `BUDGET_LIMITS.default = 20`, in `utils/geminiUsage.ts:11`.
  It's a cautious guess for Gemini's free tier, not a number from Google.
- Striker learns the real limit: when Gemini refuses for the day,
  `learnLimit()` saves how many requests it had accepted. Striker then
  stops 1 below that (`effectiveBudget`).
- Settings → "Daily Gemini budget" already lets you set it from 1 to
  1,000. Today the learned number appears only when it's lower than your
  setting.
- Gemini is already skipped once the budget is used up
  (`utils/ai/router.ts`, `candidates()`): research moves on to Groq,
  Cloudflare and the rest, if they're set up.

### 8.2 Changes

- The Settings → AI → Gemini card shows:
  "Daily budget: 20 (default) · learned from Google: 37 on 8 Dec · used
  today 12".
  It also links to <https://aistudio.google.com/rate-limit> ("See your real
  limits") and keeps the manual number field.
- **Expected split before a run** (shown in Write, §5.2): for each
  provider, the calls this run needs, compared with what that provider has
  left today. For example, "12 companies → Gemini 8 · Groq 4". If the
  total doesn't fit, it says how many companies fit today.
- **50+ companies a day:** a test simulates 60 companies with Gemini's
  budget at 20. It checks that every company is researched, that the rest
  goes to Groq and Cloudflare, and that every quality check still runs.

### 8.3 Speed: measure first

1. I add a timing log per run (`utils/ai/timing.ts`). It records, per
   stage:
   - page fetching;
   - each AI call (by provider);
   - waiting for rate limits;
   - retries;
   - quality checks.
   It is stored with the run and shown under Details, as a breakdown
   table. It holds no page text and no keys (NFR12).
2. I run 3 companies live and show you the breakdown. Then I fix the
   biggest causes, in this likely order, and confirm each one with numbers:
   - fetch pages in parallel (per site, polite);
   - skip a rate-limited provider instead of waiting (today Gemini is
     spaced 12 s apart);
   - Readers on Groq, the Writer on Gemini;
   - several companies at once, within each provider's limits;
   - a 30-day research cache (check what is already cached);
   - shorter prompts.
3. You get before and after timings for the same 3 companies. Quality
   checks are never skipped.

The live run needs your API keys in `.env.test`. I'll read only the key
names it needs and never print them.

## 9. Build order and checkpoints

Each step runs the four checks (test, typecheck, build, build:gas), then is
committed and pushed.

1. ✅ Bugs 1–3.
2. **Checkpoint A:** theme tokens, Appearance switch and contrast test,
   then screenshots for you.
3. Campaign frame: routes, sticky footer, browser Back, step renames.
4. Review as the finished email, plus the Details panel.
5. Send a test to myself (sender 1.11.0: version bump, an intended-fix
   entry, a behaviour test, and a release).
6. Import wizard: column preview, inline row fixes, template download.
7. Recipients, Write and Send & track simplified.
8. Collapse rules: remove Expand/Collapse all and the remembered state;
   one-line summaries in Settings and Profile.
9. The rest of the screens against the §7 audit; the table updated.
10. Research: the budget card and expected split, then timing, then the
    3-company measurement for you, then the speed fixes with before/after.

Research (10) doesn't depend on the UI. If you'd rather have it first, it
can go before step 3.
