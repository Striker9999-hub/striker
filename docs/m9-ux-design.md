# M9 – UX redesign: design

Status: **decided 7 Dec 2026**: U1–U13 as proposed; U14 changed (light and
dark theme, following the system setting, from the same tokens). M9 is
built before M8. This milestone changes screens only: no change to the logic, the
safety rules or the sender. Mockups: `docs/mockups/m9/` (HTML plus PNG
screenshots; sample data, not wired to anything).

## 1. Goal

Concise, attractive, easy to use. One place to work, one obvious next
step, details only when you ask for them.

## 2. One app tab with a left menu

- `app.html` replaces the Options, Profile, Contacts, Research, Drafts and
  Campaign pages. The left menu has **Home, Campaigns, Contacts, Profile,
  Settings**.
- Research and Drafts disappear as separate places: they become steps of a
  campaign.
- The setup wizard stays a guided flow, restyled, opened from Home until
  setup is done (U12).
- Routes use the URL hash (`#/home`, `#/campaigns/<id>/review`, …), so
  links from the side panel and the browser's Back button work.
- Chrome's "Options" item opens `app.html#/settings`. The old page URLs
  forward to the matching route for one version (U10).

## 3. Home (mockup `home.png`)

- **Next step card** (blue, yellow button): the single most useful action,
  chosen by the rules in §6.
- **Sending card:** running, paused or test mode; sent today of the cap; next
  send time; Pause and Resume.
- **Three numbers:** emails sent, replies (with rate), follow-ups due. The
  follow-ups card appears only once M8 exists (U13).
- **Campaigns list:** each campaign's step, progress bar and one chip
  (to review, sending, replies).
- **New campaign** button.
- **Setup:** while setup isn't finished, a checklist card replaces the
  numbers.

## 4. A campaign in 4 steps (mockups `step1`–`step4`)

A stepper with a progress bar sits at the top. Finished steps get a tick,
and you can go back to any finished step.

1. **Contacts:** tick the lists (or open a list to pick contacts). A summary
   card shows emails, companies and how many are left out, with "Details"
   for who and why. Then Continue.
2. **Prepare:**
   - One button, "Prepare 32 emails". It researches the companies that need
     it (including looking for missing websites), then drafts every email
     (AI or template, by the existing routing).
   - One progress bar plus a short company list with status chips. The
     Gemini budget is shown beside it, with "Stop after this company".
   - Anything optional, such as found websites to confirm, appears as one
     small card that doesn't block.
3. **Review:**
   - One email at a time: Approve, Edit or Skip, with keyboard shortcuts
     (A, E, S, ← →).
   - A list of recipients on the left shows each one's state.
   - "Why this email?" opens the evidence.
   - A **Must fix** stays visible on the email and blocks approving it.
   - **"Approve all N remaining"** approves only emails with no Must fix;
     those with one stay for you.
4. **Send & track:**
   - Entering it shows the schedule and one confirmation ("Queue 30
     approved emails"). This is the existing batch approval, now at the
     step boundary.
   - Then: sent / of total with the next time; replies; follow-ups; a
     table with filters (All, Replied, To check, Follow-ups due); row
     actions (Edit, Remove, Restore, Retry, Mark outcome) behind
     "Details"; Pause and Cancel.

## 5. Side panel (mockup `sidepanel.png`)

- Status chip, sent today with a progress bar, next send time, replies (new
  ones marked).
- **One next-step button** (§6).
- "Open Striker" and Pause.
- Nothing else. Warnings appear only when you need to act; they then become
  the next step.

## 6. The next step (Home and side panel)

The first rule that applies, in order:

1. Setup isn't finished → **Finish setup**.
2. The sender paused itself (quota, permission, bounces) → **See why sending
   paused**.
3. Emails to check (uncertain sends, auto-replies to check) → **Check N
   emails**.
4. A campaign in Review → **Review N emails**.
5. A campaign in Prepare (not drafted yet) → **Prepare N emails**.
6. New replies since you last looked → **See N new replies**.
7. Follow-ups due (after M8) → **Draft N follow-ups**.
8. Otherwise → **Start a campaign**.

## 7. Visual style and wording

- **Colours from the icon:** blue `#2563EB` for primary actions and the
  current step; yellow `#FBBF24` for the single next-step button only; soft
  tints for chips.
- **Status chips:** green = done or OK, blue = in progress, yellow = needs
  you, red = must fix, grey = waiting or neutral.
- **Look:** white cards on a light grey background, 14 px corners, system
  font, simple line icons as inline SVG (no icon fonts, no web fonts, no
  external requests).
- **Messages:** plain language, the action first ("Review 12 emails", not
  "12 drafts in state drafted"). Warnings only when you need to act;
  everything else sits behind "Details". Test mode (DEV_MODE) is a quiet
  chip, not a warning banner.
- **Empty states:** each one says what it's for and gives one button
  ("No contacts yet. Import a CSV to start.").
- **Accessibility kept:** keyboard use, visible focus, labels and roles;
  colour is never the only signal (chips have text).

## 8. Decisions

| # | Decision | Proposal |
| --- | --- | --- |
| U1 | One app page | `app.html` with hash routes and a left menu (Home, Campaigns, Contacts, Profile, Settings); Options, Profile, Contacts, Research, Drafts and Campaign pages merged into it. |
| U2 | Research and Drafts | No longer separate menu items: they are the Prepare and Review steps. Company research details stay reachable from the campaign ("Details") and Contacts. |
| U3 | What a campaign is | A draft batch plus its queued emails (as now). Its step comes from its state: no batch → Contacts; drafts missing → Prepare; drafted, not queued → Review; queued → Send & track. One campaign in preparation at a time (as now). |
| U4 | Prepare | One button runs research, then drafting, as one run. The same Gemini budget, estimates, stop and resume as today; companies with little information get the template automatically (existing rules). |
| U5 | Review approvals | Approve, Edit or Skip per email is kept on the draft (a new `approved` flag in the browser). Queueing is still the one batch approval, at the start of Send & track, and queues only approved emails. Skipped and unapproved emails stay out. |
| U6 | Approve all remaining | Approves only emails without a Must fix, after a confirmation that says how many. |
| U7 | Side panel | Status, sent today, next send time, replies, one next-step button (rules in §6), Open Striker, Pause. |
| U8 | Visual system | Tokens, cards and chips as in §7 and the mockups; light and dark theme from the same tokens, following the system (U14). |
| U9 | Wording | Plain-language rewrite of messages, with warnings only when action is needed. Safety messages (cap, window, opt-out, DEV_MODE, Must fix) keep their meaning. |
| U10 | Old pages | Forward to the new routes for one version, then removed. Bookmarks keep working meanwhile. |
| U11 | Logic untouched | `utils/` and `shared/` logic, the sender and the safety rules are reused as they are; only screens, components and their tests change. Page tests are rewritten against the new screens, and the logic tests stay. |
| U12 | Setup wizard | Kept as a guided flow inside the app (`#/setup`), restyled, with the same steps. |
| U13 | Things from M8 | Replies (auto), "Auto-reply? Check" and follow-ups appear only when M8 exists; until then Replies shows what you marked. |
| U14 | Dark theme | **Decided (changed):** light and dark, following the system setting, from the same design tokens. |

## 9. Order with M8, and milestone numbers

- M8 (reply detection and follow-ups) is still waiting on decisions F1–F16.
- **Proposal: build M9 first, then M8 inside the new screens.** The
  follow-ups view, "Replied (auto)" and the auto-reply check then get built
  once instead of twice.
- Cap ramp-up becomes **M10**: the M8 design had proposed moving it to M9,
  and M9 is now this redesign.

## 10. Plan (after the decisions)

1. App shell and menu, routes, design tokens, components (card, chip,
   stepper, progress bar, empty state, icons).
2. Settings and Profile moved in.
3. Contacts.
4. Campaign steps 1 and 2.
5. Step 3 (review one at a time).
6. Step 4 (send and track; Campaign page actions).
7. Home and side panel with the next-step rules.
8. Old pages forward.
9. In-browser run.

Each step runs the four checks and is committed and pushed.
