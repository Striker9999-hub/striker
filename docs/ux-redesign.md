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

**What actually changed (9 Dec 2026):**

| Screen | Done |
|---|---|
| All long pages | Expand all / Collapse all and the remembered state removed. A finished section is one line, "✓ Title · summary [Edit]"; it opens by itself if it stops being finished. |
| Home | Setup progress shows only until setup is done. The two stat cards stay (with coloured icons, as asked later). |
| Import | Wizard File → Match columns → Check → Done. Filter chips and the "valid format" paragraph removed; separator, list name and time zone under Details; rows fixed inline. |
| Recipients | One sentence, list ticks, one summary line, each person with a tick, avatar and the reason they're left out. The three big numbers are gone. |
| Write | Live status per company (§11.1); the old Research and all-drafts pages are gone (their routes open Write and Review). |
| Review | As §5.3. Next stays grey while emails still wait, so Approve is the one main button. |
| Send & track | Schedule line and one button; "Try again" / "Open Settings" when the sender doesn't answer; "Fix it in Review" for a Must fix; Send now with "Update sender" on old senders. |
| Settings | Main: Your email, Sender (one line), Sending limits (one line: "up to 20 a day, Mon–Fri 09:00–17:00 recipient time"), AI key, Theme, Delete. Advanced: pause alerts, Not now, Gemini budget, AI providers, website finder, drafting options. |
| Your email | About you first. Target roles, seniority, opportunity type, locations, remote and availability are optional, under "What you're looking for (optional)"; empty ones are "not given" in the prompt. The "Ready to draft" checklist is gone. |

Not done yet: Learn-more paragraphs to InfoTips in Settings; the shorter
setup wizard (§10.1).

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

---

## 10. Feature freeze and the core path (9 Dec 2026)

Striker is hard to use. Until the core path is easy, there are no new
features: only the redesign work already planned gets finished.

**Core path:** Import CSV → Research & drafts → Review → Send.

**Bar for v1:** a new user sends 10 good emails within 15 minutes of
installing, without help. The bar and its checklist are in
`docs/roadmap.md`.

Theme screenshots (checkpoint A) are in `docs/mockups/redesign/`:
`home`, `contacts-import`, `review` and `settings`, each `-light.png` and
`-dark.png`.

### 10.1 What to remove or hide (waiting for your OK)

"Advanced" means Settings → Advanced: one collapsed group at the bottom
of Settings.

**Menu and first run**

| Now | Proposal |
|---|---|
| Menu: Home, Campaigns, Contacts, Profile, Settings | Home, Campaigns, Contacts, Settings. Profile becomes "Your email" inside Settings, and Write links to it when it's needed. |
| Setup wizard: 12 steps, "about 10–15 minutes" | **The biggest blocker for 15 minutes.** I propose cutting it to about 5 steps: one "Make a copy" link to a ready Sheet with the script already in it, then Deploy, Paste code, Test email, Done. "Create the tabs", "Paste the web app URL" and "Sending pace" go away (the tabs are created on first run, the code carries the URL, and the pace uses safe defaults). This needs a check that a copied Sheet keeps its bound script, which I'll do before building. |
| "AI key (optional)" setup step | It stays, as one paste with the link. Without a key, emails use the template only, and the screen says so. |
| Profile "Ready to draft" checklist | Removed. Write says what's missing, at the spot, with the fix. |

**Campaign (core path)**

| Now | Proposal |
|---|---|
| Separate Research page and "All drafts on one page" | Removed. Research and drafting become the Write step (§11.1). Review is one email at a time. |
| Per-company "template or AI" choice before drafting | Hidden. The default for everyone is template + one AI personal line. "Use template only" appears per company only when its research fails. A full AI draft goes to Advanced. |
| "N websites found" section, website finder options ("exact matches only") | Automatic. Results go under Details; the option goes to Advanced. |
| Request counts on buttons ("Regenerate · 1 request"), Gemini budget numbers, provider and model names | Removed from the core path. Only one plain line, and only when it matters: "Gemini limit reached → continuing with Groq." |
| Expected provider split before a run (my §8.2) | Replaced by "About 4 minutes for 12 companies". The split goes to Details. |
| Keyboard-shortcut tip, draft state chips, evidence | Behind Details (as in §7). |

**Contacts and import**

| Now | Proposal |
|---|---|
| Delimiter and encoding pickers | Hidden unless detection failed. |
| Default time-zone picker, time-zone column, "Time zones: 0 from their own columns…" line | Moved to Details. Safe defaults: the Sheet's time zone, as today. |
| Filter chips (9 of them) | Removed. The two counts that matter can be clicked instead. |
| Same-company notes, "A valid format doesn't prove…" | Same-company notes go to Details; the paragraph is removed. |
| Sheet check (do-not-contact, already contacted) | Stays: it protects you. One line, problem rows listed under it. |

**Settings**

The main group keeps:
- Sender: one line when connected, with Edit.
- Sending pace: one line ("Safe: up to 20 a day, weekdays 09–17"), with
  Edit.
- AI key: one field.
- Theme.
- Delete all data.

These move to Advanced:
- the exact min/max per day, gap minutes and sending days;
- pause alerts;
- "Not now" days;
- the Gemini daily budget, with what was learned from refusals;
- AI providers (cards, test set and bench, Check for new AI options);
- website-finder and drafting options;
- connecting with the URL and secret separately;
- Expand all / Collapse all, which is removed rather than moved.

**Profile ("Your email")**

The main part keeps: your name, the email template (pre-filled with a
good default), and the signature and opt-out line.

These become optional, under "Better personal lines":
- the resume: the personal line links one company fact to one fact from
  it, so this is recommended but not required;
- the sample email, used as the voice example.

These move to Advanced, with defaults:
- preferences (target roles, seniority, opportunity type, locations).

**Side panel:** no change. It's already one status line and one button.

**Approved 9 Dec 2026**, with two changes:
- "Your email" keeps a short **About you** box: role, years of
  experience, and 2–3 real achievements. It's filled from the resume when
  one is uploaded; otherwise you type it. The Writer uses only these facts
  about you.
- A copied Sheet keeps its bound script but not the web app deployment.
  The short setup is therefore: Make a copy → Deploy → Paste code → Test
  email → Done.

### 10.2 What still gets built under the freeze

Only what serves the core path or makes it easier:

| Item | Status |
|---|---|
| Plan steps 3–9 (frame, Review, Send a test, import, steps, collapse rules, audit) | ✅ Planned. "Send a test" is sender 1.11.0, approved. |
| Write step as the research & drafting screen (§11.1) | ✅ Core path. |
| Every waiting, empty, error and blocked state: why in one sentence, fix button right there (§11.2) | ✅ Ease of use. |
| Send now: show "Update sender" instead of hiding it (§11.3) | ✅ Small. |
| Playwright end-to-end tests, the suite run 10 times for flakiness (§11.4) | ✅ Quality, no user-facing change. |
| Human-sounding drafts: template + personal line by default, style rules, voice from your sample, check-then-rewrite-once-or-drop, free providers by default | ✅ Built 9 Dec 2026: researched companies get your template plus one line (a full AI email is an Advanced option). The line writer gets one checked company fact and your About you facts (role, years, achievements only) and must link one to the other in about 30 words (max 35), in your sample's tone, avoiding a banned-phrase list. Each line is checked: company terms against the fact, every claim about you against About you (names, numbers, years, "I built/I use…"), banned phrases, filler, familiarity, hiring. A failed line is rewritten once with the reason; a second failure drops it and the email uses the template alone (shown as the reason in Review). Writer order: Gemini, then Groq, Cloudflare, Mistral, OpenRouter, all held to the same check; no paid provider by default. The sample's text is never sent, only its shape (privacy). |
| Research speed fixes (parallel fetch, skip a limited provider, cache) | ✅ The core path's slowest part. Timing is measured first. |
| Gemini budget card with the AI Studio link | ⏸ Moves to Advanced only. |
| Bench "sounds human" column, paid Anthropic/OpenAI Writer candidates | ⏸ Frozen until v1. |
| AI step 4 (Checker, depth levels) | ⏸ Frozen. |

## 11. Additions (9 Dec 2026)

### 11.1 Write: research & drafting

```
Writing your 12 emails. You can review finished ones now.
████████████░░░░░░░░  7 of 12 · about 2 min left     [Pause] [Cancel]

Acme          ✓ Ready                                 [Review →]
Beta GmbH     ✓ Ready
Callback      … Checking facts
Newco         … Reading website
X Corp        ⚠ No facts found: template used         [Retry] [Skip]
Datawerk      ✕ Website didn't load                   [Retry] [Use template] [Skip]
…
───────────────────────────────────────────────────────────────────────
[← Back]                                [ Next: Review 7 ready emails → ]
```

- The statuses are Waiting, Reading website, Checking facts, Writing and
  Ready, or "No facts found: template used". Each is one plain word.
- **Pause** keeps what's finished, and **Resume** continues from there.
  **Cancel** asks first, then keeps the finished drafts.
- Each company has Retry, Use template and Skip. Finished drafts open in
  Review while the rest keep running.
- It ends with a plain summary: "12 emails ready: 9 with a personal line,
  3 template only (no facts found). Next: Review."

### 11.2 Waiting, empty, error and blocked states

Each state says why in one sentence and has the fix right there.

| Screen | State | Sentence | Fix |
|---|---|---|---|
| Recipients | No lists | "No contacts yet. Import a CSV to start." | **Import contacts** |
| Recipients | Nobody ticked | Next says "Tick a list first: nobody gets this campaign yet." | the list ticks above |
| Recipients | Person left out | Chip: do-not-contact / already contacted / queued / Not now | — (protects you) |
| Import | Bad email, no first name | "\"carl@\" isn't a valid email format." / "No first name." | inline field + **Save** (or "Hello,") |
| Import | Nothing importable | Next: "No row can be imported yet: fix the rows marked above." | the inline fixes |
| Import | Sheet check not possible | "Connect your sender first: the list lives in your Sheet." | **Connect your sender** |
| Write | No AI key / Your email missing | "Personal lines need Your email first…" | **Open Your email**, **Add your AI key**, **Use template** |
| Write | A company failed | Chip "Problem" with the reason | **Retry**, **Use template**, **Skip** |
| Review | Nothing to review | `emptyReviewReasons`: why the count is 0 | the matching button |
| Review | Must fix | at the exact spot in the email | one-click fix |
| Send | Nothing approved | "No approved emails yet." | **Go to Review** |
| Send | Sender not answering | "Your sender isn't connected or didn't answer." | **Try again**, **Open Settings** |
| Send | Approved email has a Must fix | "An approved email now has a Must fix." | **Fix it in Review** |
| Send & track | Send now on a sender < 1.8.0 | "Needs sender 1.8.0." | **Update sender** |
| Home / side panel | Not connected | "This browser isn't connected to your sender." | **Connect your sender** (main button) |
| Settings | Sender needs an update | the update banner, section opens by itself | **How to update** steps |

### 11.2a Subjects and links in first emails (9 Dec 2026)

- Each email gets its own subject. The line writer suggests one per
  contact (3–7 words, sentence case, about the company or the one fact,
  honest), checked like the line: no "Re:"/"Fwd:", "quick question",
  capitals for emphasis, emojis, exclamation marks or clickbait, and every
  name or number backed by the fact, the company or About you. A checked
  subject is kept even when the line is dropped.
- Without a passing AI subject, emails use your subject templates in turn
  (Settings → Your email → Email template → Other subjects): each company
  starts one further along and its next contact takes the next one, so
  with {company} no two emails share a subject.
- Review shows the subject, editable as before.
- "Links in first emails" (on by default): off sends first emails without
  the links in your signature (a line left as just "LinkedIn:" goes too).
  Follow-ups and replies keep the signature as it is.

### 11.2b Home numbers and their pages (9 Dec 2026)

- Home's cards only show numbers: "Sent (all time)" and "Replies: x of y (z%)"
  ("marked by you" is the ⓘ tip until reply detection exists). Both are links.
- `#/sent`: every sent email, filtered by campaign and date (any time, today,
  7 or 30 days) and searched by address or subject; open one to read it as sent;
  mark Replied, Bounced, Not now or Opted out (the last two ask first).
- `#/replies`: everyone marked with a reply outcome; mark Interview, Positive,
  Not now or Opted out, plus a short note per contact (this browser only,
  `contactNotes` in local storage).
- Sending card: "Running · nothing waiting to send" when idle; "Change" next to
  "Sent today" opens Settings → Sending limits (`#/settings/limits`).

### 11.3 Send now

Send now needs sender 1.8.0 or later. On an older sender the button
stays visible but disabled, with "Needs sender 1.8.0. → **Update
sender**" next to it.

### 11.4 End-to-end tests

- Playwright loads the built extension, with a fake sender (a local web
  app stub that speaks the real protocol) and fake AI providers.
- One test clicks through: import CSV → research → review → approve →
  send now → delete campaign.
- Error tests: AI quota (it falls back to the next provider), sender
  offline (the message and Try again), and a missing first name (the
  inline fix).
- The whole suite is run 10 times in a row. Any flaky or failing test is
  reported and fixed.

Status (9 Dec 2026): built. `npm run e2e` (one run) and `npm run e2e:repeat`
(10 runs in a row; the last 10 runs passed 120 of 120, no retries).

- The sender is the real `apps-script/dist/Code.js` in the fake Google
  runtime the unit tests use (`tests/gas/harness.ts`), behind the web app
  URL through Playwright routing; websites (`*.example`) and Gemini/Groq are
  fakes in `e2e/world.ts`. Every other request is blocked.
- Chrome's site-access prompt can't be clicked by Playwright, so the tests
  load a TEST-ONLY copy of the build (`scripts/e2e-test-build.mjs` →
  `.e2e-test-build/`, gitignored, outside `.output/` where `wxt zip`
  packages). It is renamed "Striker E2E TEST BUILD (never publish)", carries
  a marker file, and is pre-granted only the reserved `.example` sites.
  `tests/e2e/testBuild.test.ts` checks it never reaches a release path and
  that the real manifest has no `host_permissions`.
- Tests: the click-through (`e2e/flow.spec.ts`), the three error cases
  (`e2e/errors.spec.ts`), back/forward and unsaved edits
  (`e2e/navigation.spec.ts`).
- Fixed on the way: thin research (one checked fact) now gets the personal
  line by default and is labelled "Few facts", not "No facts found"; a send
  that fails offers its own Try again; deleting a campaign no longer counts
  log lines as emails.

### 11.5 Contacts & import (10 Dec 2026)

1. **Contacts page.** Each list is a full-width row (avatar, name,
   "N contacts · date"); the row opens it, and ⋯ holds Rename, Export CSV
   and Delete list. Deleting asks, and offers "Also remove contacts that
   aren't in any other list" (off: they're kept in "Contacts without a
   list"); the Sheet's records never change. The only Start a campaign is
   the open list's. Re-import rule: a list gets every valid row of its
   file; a contact already stored elsewhere is updated there too and stays
   in its old list; no list is removed. A campaign picks each address once
   (`oncePerAddress`). The table has First name / Last name, status chips
   and a one-line time zone ("New York, Mon–Fri 9–17").
2. **Ready-made emails.** Subject and Body columns (multi-line quoted
   bodies) are stored per contact (`ready`); Check shows "N ready-made
   emails found" and "My bodies already include my signature" (off: the
   signature is added; `signatureFor`). Routing gives them template reason
   `ready` (no research; do-not-contact and already contacted still win),
   and placeholders are still filled. When everyone picked has one, Start a
   campaign builds the batch and opens Review (`startReadyBatch`); otherwise
   Write runs for the rest and Review lists the rows with only a subject or
   a body. All checks apply; stock phrases are a non-blocking warning.
   Approval is still required, and the opt-out line is always added.
3. **Opt-out line optional** (user's decision, 9 Dec 2026; sender 1.12.0).
   Settings → Your email: "Add an opt-out line to every email", on by
   default; off shows "Emails without an easy way to opt out get more spam
   reports." and hides the line (kept for later). Emails then carry
   `OPT_OUT_OFF`; an older sender is refused before queueing, with a hint
   to update. Not built: the switch on the ready-made import and the
   per-campaign override (not in the final request).
4. **Flexible files.** Code matching first: more synonyms (Topic → Subject;
   Message / Content / Mail text → Body; Recipient / E-mail address →
   Email), "Title" is the subject in a file with bodies, a body split over
   columns ("Paragraph 1", "Paragraph 2") is joined in column order with
   blank lines (role "Body (next part)"), other columns can be kept as
   contact info (shown in Notes, exported). A body starting with
   "Subject: …" gives the subject. When code isn't confident
   (`detectMapping().confident`), the AI chain suggests a mapping from the
   headers and 3 sample rows (`utils/columnSuggest.ts`), shown as a
   suggestion. Match columns always shows the first finished email exactly
   as sent (`utils/readyPreview.ts`) and the signature option; Next
   confirms it, and Review approval is still required.
5. **Auto-format bodies.** A ready-made body with no blank line is split
   into paragraphs by code (`utils/bodyFormat.ts`): greeting alone,
   paragraphs of 2–3 sentences (earlier at a topic change), closing alone;
   line endings and spaces normalised. The words must stay identical, else
   the body is kept. The original is kept (`ready.unformatted`): the
   preview says so and Review offers "Undo formatting" per email. No AI is
   used (code was enough for the break choice).
6. **Templates.** The drop zone offers "Download template: Contacts only ·
   Ready-made emails" (`public/contacts-template.csv`,
   `public/ready-emails-template.csv`: Email, First name, Last name,
   Company, Location, Subject, Body; 2 rows with their own subjects and
   quoted multi-line bodies, one using the optional {company}).
7. **Settings sections.** See design-system.md, `Section`: the whole
   collapsed row opens it, Save collapses it, Cancel/Escape ask before
   discarding.
8. **Mouse Back/Forward.** Every page and campaign step is a history entry
   (hash routes, `useHashRoute`). As a fallback, AppShell handles mouse
   buttons 3 and 4 itself on mouseup and cancels them, so Chrome never
   moves twice. Playwright checks real input events (CDP back/forward
   buttons, one step each, also between campaign steps) and the fallback
   alone (DOM events).

### 11.6 Draft quality fixes (9 Dec 2026)

1. **Personal line links to you.** A line must name one About you item
   and speak in the first person; a line about the company alone fails
   the check (rewritten once, else dropped).
2. **Order and joins.** Emails follow greeting → who you are → personal
   line → proof → ask → closing (AI full drafts are told so). The line
   writer gets the template sentences before and after `{personal_line}`
   (`lineSurroundings`) and must continue from them. Review warns
   (`utils/emailFlow.ts`) when the ask isn't last or the line sits after
   it; the template check warns when `{personal_line}` comes first or
   after the ask.
3. **Company looks like a city.** `looksLikePlace` (known countries,
   regions, cities, zone cities): warning `company_place` at import and
   in Review.
4. **Signature capitals.** ALL CAPS name and signature lines become normal
   case on save, on load and when sent (`utils/nameCase.ts`); emails,
   links and abbreviations (QA, AI) stay. The saved signature always beats
   the resume's name, which is only the first default.

### 11.7 Follow-up campaigns from a ready-made CSV (9 Dec 2026)

User's decision: built now, before M8; sent as a **new email** with the
file's subject; switch to replies in the same thread when M8 is built.

1. **Import.** A ready-made file can be marked "These are follow-ups to
   people I've already emailed" (`ContactList.followUp`). Its contacts
   start ticked although already contacted; stored copies in other lists
   are never changed (their first emails stay as they were).
2. **Who gets one** (`utils/followUps.ts`, facts from `listQueue`: every
   row including archived ones, and every outcome; cached, refreshed when
   older than 5 minutes): a first email sent at least 2 business days
   ago (Mon–Fri; Settings → Follow-ups, 2–14, changed 9 Dec 2026; a
   Friday email's follow-up is due Tuesday), no other email
   sent or waiting, and no replied / positive / interview, opted out,
   bounced or Not now; do-not-contact still wins. Others are left out with
   a reason ("Follow-up from 11 Dec", "Replied", …).
3. **Sending.** The usual ready-made path: Review (chip "Follow-up · first
   email …"), approval, cap, gap and window. Right before queueing the
   facts are read again; anyone who no longer qualifies is left out and
   reported, and nothing is queued if the sender can't be reached. No
   sender change.

### 11.8 Send now progress in Send & track (9 Dec 2026)

While a Send now run goes out, each waiting email reads "Sending now · #3
of 9, about 15 min left" (the run's ids are kept locally, so sent ones
still count; one every 5 minutes from the scheduled one). The page checks
every 15 seconds while a run or a send is under way (else every minute),
and reloads the list even when getStatus fails (the sender answers "busy"
while it sends), so sent emails show "Sent" with their time.

### 11.9 Warm weekend notes (9 Dec 2026, sender 1.14.0)

User's decision: like follow-up campaigns, from a ready-made CSV.

1. **Import.** "These are warm weekend notes" (`ContactList.weekendNote`;
   one of the two options with follow-ups). Same import rules as
   follow-ups: already contacted people stay ticked, other lists untouched.
2. **Who gets one** (`weekendNoteVerdict`): someone already emailed, at
   least 2 business days after their **last** email, with nothing else
   waiting for them, and never a 4th email (at most 3 per person). Left
   out: replied, opted out, bounced, Not now, do-not-contact.
3. **Sending.** Review ("Weekend note" chip), approval and the daily cap as
   usual; queued with `window: "weekend"`. Sender 1.14.0 sends such a row
   only Sat/Sun 10:00–16:00 in the recipient's zone (`WEEKEND_NOTE_WINDOW`
   in `shared/limits.ts`); a weekend that passes waits for the next one, and
   the user can remove it. The window is in the content hash, Send now
   never applies (`weekendOnly`), and older senders are refused before
   queueing.
