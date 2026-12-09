# M11 – Easy setup and polish: design

Status: **decided 8 Dec 2026** (answers in §6). **Setup, wizard and
one-click updates built 10 Dec 2026** (sender 1.15.0; see the roadmap). Path
A needs a third scope the table below missed: `script.external_request`,
because every `UrlFetchApp` call needs it. The visual pass and the
must-fix polish are built now (as the "concise, systematic UI" work, see
`docs/design-system.md`). The wizard, the sender changes and the store
material wait until after M8 (§7).

**Goal:** someone with no coding skills goes from installing Striker to
receiving their first test email in **under 10 minutes**, with no
terminal, no clasp and no code editing.

Today's setup (M3) works, but it takes 10 screens and about 15 minutes. The
user deploys a web app by hand, pastes its URL into a Sheet cell, runs a
menu item, and copies a code shown once. Updating the sender needs clasp, or
pasting a new script into the editor and deploying a new version.

## 1. What Google allows

### 1.1 The pieces that have to exist

Every user needs three things, all in their own Google account (there is no
Striker server, and M11 doesn't add one):

1. **A Google Sheet** holding Queue, SendLog, Exclusions, Outcomes,
   Contacted and Settings.
2. **The sender script** bound to that Sheet. It sends through the user's
   own Gmail.
3. **A web app deployment** of that script (an `/exec` URL), which the
   extension calls with the secret. Only this deployment is reachable from
   the browser.

### 1.2 Options for each step

| Step | Option | Manual clicks | New Google permission | Notes |
| --- | --- | --- | --- | --- |
| Sheet + script | **"Make a copy" link** to a template Sheet (`…/spreadsheets/d/<id>/copy`) | 1 ("Make a copy") | none | Copying a Sheet copies its bound script, and the copier owns both ([Google: bound scripts](https://developers.google.com/apps-script/guides/bound)). Already used by M3. Google's copy dialog mentions the attached Apps Script; spike E1 confirms what a stranger sees. |
| Sheet + script | Editor add-on from the Workspace Marketplace | 1 (Install) | none for the user, but see the note | Updates would be automatic, but an add-on runs in **our** Cloud project. The full Gmail scope is "restricted", so Google requires OAuth verification and a yearly paid security assessment (CASA), and the extension would need a hosted web app. That makes Striker a hosted service. **Not proposed.** |
| Tabs | **Set up** menu item (exists) | 1 | none | Creates the tabs, Settings rows and the secret. |
| Web app | **Manual deploy** (today) | about 7: Extensions → Apps Script → Deploy → New deployment → type Web app → Who has access: Anyone → Deploy | none | Error-prone for a beginner: the type gear, "Anyone" vs "Anyone with Google account", then copying the URL. |
| Web app | **Set up deploys it itself** through the Apps Script API (`projects.versions.create`, `projects.deployments.create`) called with `UrlFetchApp` and the script's own token | 1 toggle, once: "Google Apps Script API" **On** at `script.google.com/home/usersettings` | **yes:** `script.deployments` and `script.projects` ("Create and update Google Apps Script deployments / projects"), shown on the same consent screen as the existing scopes, so no extra screen | Google requires the user to turn the API on first ([Project management](https://developers.google.com/apps-script/api/samples/manage)); a script can't flip that switch. The deployment's response contains its `/exec` URL, so **nobody copies or pastes a URL**. Calling the API from the script's default Cloud project needs a spike (E2). |
| Web app URL | Script reads its own URL (`ScriptApp.getService().getUrl()`) | 0 | none | **Unreliable:** it can return the `/dev` URL or another deployment's id ([reports](https://groups.google.com/g/google-apps-script-community/c/0snPFcUqt40), [Tanaikech 2022](https://tanaikech.github.io/2022/06/11/report-recent-value-of-scriptapp.getservice.geturl-in-google-apps-script)). Not proposed. |
| Web app URL | Paste the URL into a box in the **Set up dialog**, not into a Sheet cell | 1 paste | none | The fallback when the API toggle is off: the dialog checks the URL on the spot. |
| Connection code | Copy from the Sheet, paste in the extension (today) | 2 | none | Shown once; easy to lose. |
| Connection code | **Handed over directly:** the Set up dialog sends the code to the extension through `externally_connectable` (a manifest key, **not a permission**, no install warning) | 1 click ("Connect Striker") | none | The extension asks "Connect to the sender in 'My Striker Sheet'?" before saving, because any Apps Script dialog shares the `googleusercontent.com` origin. Spike E3. Copy and paste stays as the fallback. |
| Authorizing | "Google hasn't verified this app" → Advanced → Go to … → Allow | 3 | – | **Can't be automated or avoided.** The script is the user's own unpublished copy using a restricted scope; Google shows this warning for every such script. The wizard shows a screenshot and says why it's safe. (It does mean the 100-user cap for unverified apps doesn't apply: each copy is its own project.) |
| Gemini key | Link straight to `aistudio.google.com/apikey`, paste | 3 | none | A key can't be created for the user: it needs their Google sign-in on Google's own page. |

**Things that can't be automated, and why:**
- **Making the copy:** Google requires the user to confirm a copy into
  their Drive.
- **Turning on the Apps Script API:** it's a per-user Google setting that
  only the user can change.
- **The consent screen and the unverified-app warning:** Google always asks
  the account owner.
- **Creating the Gemini key:** only on Google's own page, signed in.

**Google Workspace accounts** (work or school) may have an admin who blocks
"Anyone" web apps, the Apps Script API or unverified apps. The wizard
detects the failure and says "Your organisation's Google admin blocks
this; use a personal Gmail account or ask them." Striker targets personal
Gmail.

### 1.3 Proposal

- **Path A (recommended):** copy the Sheet, then turn on the Apps Script API
  (one toggle, linked directly), then Striker → Set up. Set up authorizes,
  creates the tabs, deploys the web app itself, creates the secret and
  hands the code to the extension.
  - 5 user actions, no URL, nothing typed.
  - **Cost:** two more scopes on the consent screen: create and update this
    script's deployments and its own code. They are also what makes
    one-click updates possible (§1.4).
- **Path B (fallback, no new scope):** the user deploys the web app by hand
  with screenshots and pastes the URL into the Set up dialog. The code is
  handed over as in path A, or copied and pasted. Used when the toggle is
  off, a Workspace admin blocks the API, or the user prefers fewer
  permissions.
- Both paths end in the same place, so the extension doesn't care which
  one was used.

### 1.4 Updates without clasp

New sender versions must reach users without a terminal or editor.

| Option | User steps | New permission | Verdict |
| --- | --- | --- | --- |
| **One-click "Update sender"** in the extension. The extension ships the matching sender bundle inside its own package and sends it in the request body. The sender checks it against the SHA-256 the extension expects, then replaces its own code (`projects.updateContent`), creates a version and points the **same** deployment at it (`deployments.update`), so the URL and the connection code don't change. | 1 click | the path A scopes (no extra); no `script.external_request`, because nothing is downloaded | **Recommended.** The code comes only through the Chrome Web Store (reviewed with the extension), never from a URL. The extension and sender versions are always a matching pair. |
| Download the bundle from a GitHub release (`UrlFetchApp`) | 1 click | path A scopes **plus** `script.external_request` | Worse: depends on an outside host and needs one more scope. |
| Apps Script **library**: the bound script is a small shim calling a published Striker library | Change the library version in the editor, then deploy a new version | none | Two editor steps per update, slower calls, and users can't see which code runs without looking. Not proposed. |
| Manual: paste the new `Code.js` in the editor, then Deploy → Manage deployments → New version | About 8 | none | **The fallback for path B users**, with a step-by-step page and a "Copy the new code" button in the extension. |
| New copy of the Sheet | Copy, then move the data | none | Loses or duplicates data. No. |

**Safety rules for updating (decided 8 Dec 2026):**
- **Never silent.** The extension shows the current and the new version
  and a plain "what changed" list. It installs only when you click
  **Update**. Nothing updates in the background or on a schedule.
- **Verified first.** Before anything is replaced, the sender computes the
  SHA-256 of the bundled code it received and compares it with the hash
  the extension shipped with. On any mismatch it changes nothing and
  answers `hash_mismatch`.
- **"Undo update" stays available** (see below).
- Refused while an email is being sent (the script lock).
- The previous version stays a saved version: "Undo update" points the
  deployment back at it.
- A sender newer than the extension is never downgraded.
- The update runs from the extension's Settings → Your sender, with a
  plain summary of what changes ("New: Send now. Your Sheet gets one new
  column.").
- Settings, Queue and history in the Sheet are untouched; new columns are
  added by the sender as today.

## 2. First-run wizard (extension)

It replaces today's 10-step setup page. One step per screen, a progress
bar ("Step 3 of 7"), Back on every screen, and progress saved after each
step. Each step checks that it really worked before Next is enabled.

| # | Screen | What the user does | How Striker checks | Plain-words errors (with the fix) |
| --- | --- | --- | --- | --- |
| 1 | **Welcome** | Reads what will be set up (a Sheet and its script in *your* account, no Striker server) and the time it takes (about 8 min). Path A or B is chosen later, automatically. | – | – |
| 2 | **Copy the Sheet** | "Make my copy" opens Google's copy page; screenshot of the dialog. | Can't be seen from the extension; the next step proves it. | – |
| 3 | **Turn on one Google setting** (path A) | "Open the setting" links to `script.google.com/home/usersettings`; screenshot of the toggle; "Done". "Skip: I'll deploy by hand" switches to path B (3b: deploy with screenshots). | Checked in step 4: Set up reports whether the API answered. | "The setting is still off: open it again and switch it On, then run Set up again." |
| 4 | **Set up in your Sheet** | In the copy: reload if needed, then Striker → Set up; the consent screen with the unverified-app screenshot; then "Connect Striker" in the dialog. | The extension receives the code (or the user pastes it), calls `getStatus`, and checks the version, `needsAuthorization` and that the reply comes from a sender. | "No Striker menu: reload the Sheet." / "Google blocked the deployment: your organisation's admin may block web apps. Use a personal Gmail account." / "The code is incomplete: copy it again from the dialog." / "Your sender needs permission: run Set up again and click Allow." |
| 5 | **Connect AI** (the shared screen in `docs/ai-providers-design.md` §11; until it's built, this row) | "Get a free key" opens `aistudio.google.com/apikey` (screenshots: Create API key → Copy); paste; the free-tier privacy notice; "Skip for now" possible. | One tiny Gemini request ("ping") before saving. | "Google says this key isn't valid: copy it again (it starts with AIza)." / "The free tier is busy right now: try again in a minute; your key is saved." |
| 6 | **You and your signature** | Name and signature (required), opt-out line (prefilled, editable), resume upload optional ("Do it later"). | Same checks as Profile (signature not empty, opt-out line rules). | The Profile messages. |
| 7 | **Send a test email to yourself** | One button. | `sendTestEmail`, then "Check your inbox: did it arrive?" Yes, or "Not there" with what to check. | The existing test-email messages, reworded (§4). |
| – | **Done** | "You're ready": next step "Import your contacts". The send pace defaults to the safe starting cap; changing it is in Settings, not the wizard. | – | – |

- **Time budget, path A:**
  - install: 0.5 min;
  - copy: 0.5;
  - toggle: 0.5;
  - Set up and consent: 2;
  - connect: 0.5;
  - key: 2;
  - signature: 1.5;
  - test email: 0.5.

  That's **about 8 minutes**. Path B adds 2–3 minutes. The resume and
  profile extraction move out of the critical path (Q3).
- **Screenshots** come from a real run in a clean account, light and dark,
  and are checked again whenever Google changes its screens. Each has alt
  text that describes the click.
- **Resume after closing:** the wizard reopens at the saved step. Home shows
  "Finish setting up (step 4 of 7)" until it's done.
- **Settings → Your sender** keeps "Connect a different sender" and
  "Update sender"; the old M3 page forwards to the wizard.

## 3. Sender changes (planned)

- `strikerSetup` gains path A:
  - check that the API toggle is on (one harmless API call);
  - create a version;
  - create or reuse the deployment, keeping its id in Script properties
    (`webapp` settings come from `appsscript.json`: execute as me, access
    anyone);
  - write `WEBAPP_URL` itself;
  - show the code dialog with "Connect Striker".
- An HTML Set up dialog replaces the plain alerts:
  - steps and status;
  - the URL box for path B;
  - the connect button and the copyable code.
- **New action `updateSender {bundle, sha256, version}`:** under the lock,
  path A only. Answers `not_enabled` when the API toggle is off, so the
  extension shows path B's instructions.
- `appsscript.json` gets the two script scopes, but only if you choose path
  A (Q1).
- Equivalence tests:
  - the API calls are faked in the harness;
  - path B keeps today's behaviour;
  - a new reference after deploy, as usual.

## 4. Polish audit

This list comes from reading every screen's code and wording, plus the
light and dark screenshots of Home, Review and the side panel taken at the
UI refresh (8 Dec 2026). Layout items marked *(visual pass)* need a full
screenshot run of every screen in both themes, which is the first build
step (§7).

### 4.1 Must-fix

**Status (8 Dec 2026):** items 1–3 and 5–10 are done, as the concise,
systematic UI (`docs/design-system.md`):

- Item 1: Test mode wording everywhere. The setup page still names the
  Sheet rows the person must edit, until the wizard replaces it.
- Item 3: the banner opens Settings with the steps; the one-click update
  comes with the sender work.
- Item 8: Company folds under Recipient and Reason under Status; a third
  action goes in a "⋯" menu.

Item 4 waits for the wizard (§1–§2).

**Wording and errors**
1. **Developer words on screen.** `DEV_MODE`, `DEV_ALLOWLIST` and
   `WEBAPP_URL` appear in Settings (ConnectionSection), the setup page, the
   Drafts page, the campaign page ("DEV_MODE is on: only allowlisted
   addresses receive mail") and a status reason ("Not in DEV_ALLOWLIST
   (DEV_MODE is on)").
   - Home and the side panel already say "Test mode".
   - **Fix:** "Test mode: only your test addresses receive email" everywhere.
     The reason becomes "Not one of your test addresses (test mode is on)".
     Turning test mode off moves from "edit the Settings tab by hand" to a
     guarded switch (Q5).
2. **Raw error codes.** "Your sender answered with an error (code)" shows a
   code. "The sender hit an error. Open the Sheet → Striker → Show status"
   gives no fix.
   - **Fix:** every message says what happened and the one thing to do. Codes
     stay only behind "Details for support".
3. **Version numbers instead of actions.** "Update your sender to 1.4.0 / 1.6.0
   / 1.8.0 to …" appears in up to three places.
   - **Fix:** one banner, "A sender update is ready: Update now (1 click)",
     with what's new. Feature gates say "Needs the latest sender".
4. **Setup asks people to edit cells** (WEBAPP_URL, DEV_MODE) and to keep a
   code "shown only once". Replaced by §1–§2.
5. **The Gemini key help names AI Studio but doesn't link to it.**
   - **Fix:** a direct link to the key page, plus the wizard screenshots.

**Dialogs and keyboard**
6. **Native `confirm()` boxes in 7 places:**
   - Approve all;
   - Resume after an automatic pause (Home and the campaign page);
   - Cancel campaign;
   - Regenerate an edited draft;
   - Mark as not sent;
   - Mark bounced.

   They ignore the theme (white in dark mode), can't hold formatting or
   links, and look different from the Delete and Send now dialogs.
   - **Fix:** one shared app dialog component.
7. **Dialogs don't trap focus.** In DeleteDialog and SendNowDialog, Tab can
   leave the dialog and reach the page behind it, and screen readers can
   still read the background.
   - **Fix:** set the page behind as `inert` while a dialog is open, and
     return focus when it closes (already done).

**Layout and states**
8. **The campaign table is crowded.** Seven columns (checkbox, recipient,
   company, subject, status, reason, actions); it only scrolls sideways
   under 640 px, so laptop widths wrap badly. *(visual pass)*
   - **Fix:** fold Reason under Status and Company under Recipient.
     Actions go in a "⋯" menu when there are more than two.
9. **Two different "Your sender" blocks.** The campaign page repeats
   Home's Sending card with different words ("Working…" vs "Pausing…") and
   a different button style.
   - **Fix:** reuse `SendingCard`.
10. **Plain-text empty state** on Campaigns ("No emails queued yet…") while
    Contacts and Review use `EmptyState` with an action.
    - **Fix:** EmptyState with "Start a campaign".

### 4.2 Nice-to-have

1. **Status shown as plain text** in the campaign table while Review uses
   chips. Use status chips (green Sent, amber Check needed, red Failed, grey
   Skipped, blue Sending now).
2. **Loading states vary:**
   - "Loading…", "Checking your sender…", "…" and `aria-busy` with no
     text are all used;
   - **Fix:** one small loading row component; long tasks (research,
     drafting) already show progress.
3. **Times don't say whose clock.** "next at 14:30" is your time, while the
   Send now dialog shows the recipient's. Label it "14:30 your time"
   wherever both could be meant.
4. **Missing "what next" hints:**
   - after a contact import, a "Start a campaign with this list" button;
   - after the last email of a campaign is sent, a pointer to Outcomes
     ("Mark replies as they come in");
   - the side panel's next step right after setup, before any campaign
     exists, should say "Import your contacts" *(check in the visual
     pass)*.
5. **Repeated small print.** "Sent means Google accepted the email…"
   appears under every campaign; show it once, as an ⓘ on the "Sent" card.
6. **Old pages** (options, setup, contacts…) still exist as forwarders.
   Keep them for links, but drop them from the store screenshots and the
   docs.
7. **Side panel at narrow widths:** check that long chips ("Checked
   against your Sheet on …") wrap at 320 px. *(visual pass)*
8. **Keyboard shortcuts** exist in Review (A/E/S/← →). Show them on "?"
   and list them in the help.
9. **Dark theme:** the dialog backdrop (45% black) is barely visible on the
   #05050a background. Use a lighter scrim or a border glow. *(visual
   pass)*
10. **Skip link:** add a "Skip to content" link before the left menu for
    keyboard users.

## 5. Chrome Web Store readiness

**Listing material**
- **Name and summary:** "Striker – job-search outreach from your own
  Gmail". Under 132 characters for the summary, and no "Gmail" in a way
  that suggests Google made it ("for Gmail" style per Google's trademark
  rules).
- **Single purpose** (a required field): "Helps a job seeker write,
  review and send a small number of personalised emails to companies,
  paced and sent from their own Gmail through their own Google Sheet."
- **Description:**
  - what it does;
  - the review step;
  - the safety limits (70 a day max, a gap of at least 5 minutes, working hours);
  - that the user owns everything;
  - the Gemini free-tier notice.
- **Images:**
  - icon 128 (have it);
  - 1–5 screenshots, 1280×800 or 640×400: wizard, Review, Send & track,
    Home, side panel;
  - a small promo tile 440×280 (required);
  - an optional marquee 1400×560.

  All with sample data only, no real people.

**Privacy policy** (required, because the extension handles user data, a
public URL, e.g. a GitHub Pages page in this repo). It must say plainly:
- There is **no Striker server**. The developer receives nothing: no
  analytics, no telemetry.
- **Stored in the browser** (`chrome.storage.local`): contact lists, the
  profile, drafts, settings, the Gemini key. Removed by "Delete all data"
  or by uninstalling.
- **Stored in the user's own Google Sheet and Gmail:** queue, send log,
  outcomes, do-not-contact list, the resume draft (M8). Removed by
  deleting the Sheet.
- **Sent to Google Gemini** with the user's own key: resume text (contact
  details removed), contact names and roles, company research, drafts. On
  the free tier Google may use it to improve its products and humans may
  read it (Gemini's terms). That needs the prominent disclosure the 2026
  policy update requires ([CWS policy updates 2026](https://developer.chrome.com/blog/cws-policy-updates-2026)).
- **Fetched from company websites** only after the user allows each site
  (homepage, About, careers pages).
- **Limited Use:** data is used only for the single purpose, never sold
  or transferred, and never used for ads.

**Permission justifications** (one field each):
- `storage`: keeps the user's lists, drafts and settings on their computer.
- `sidePanel`: the small dashboard.
- `optional_host_permissions: https://*/*`: asked **per site at
  runtime**, one company at a time, to read its homepage and About page for
  research; nothing at install. Reviewers look hard at broad host patterns,
  so the justification and a short screen recording should show the
  per-site prompt.
- `externally_connectable` (if E3 is built): receives the connection code
  from the user's own Set up dialog; the user confirms in the extension.

**Review risks:**
- **Spam policy:** the store bans extensions that "send messages on behalf
  of the user without giving the user the ability to confirm the content
  and intended recipients" ([Spam and Abuse](https://developer.chrome.com/docs/webstore/program-policies/spam-and-abuse)).
  Striker requires review and approval of every email before it's queued,
  and Send now confirms again. The listing and screenshots should show
  review first, and the hard cap. Words like "mass", "bulk" or "automated
  outreach" are avoided.
- **Gmail scope:** the extension itself requests **no Google scopes**. The
  Gmail access belongs to the user's own Apps Script copy, authorised by
  them in Google's own consent screen. Say so in the description and the
  privacy policy, so a reviewer doesn't expect OAuth verification for the
  extension. Google itself never reviews the per-user script, which is why
  users see the unverified warning (§1.2).
- **Remote code:** none. pdf.js and all scripts are bundled, and the
  sender bundle for updates is inside the package as data, run only in the
  user's Apps Script. Note that in the review notes.
- **Narrowest permissions:** `https://*/*` must stay optional and asked
  per site, as today. Don't add `identity`, `tabs` or `clipboardRead`.
- **AI policy (2026):** nothing in Striker works around AI safety limits.
  The Gemini free-tier limits are respected (the daily budget).
- **Accurate listing:** no claim of guaranteed delivery or replies, and no
  fake reviews.
- **Account:** a developer account (one-time $5 registration), a contact
  email, and probably 2-step verification on the publishing account.

## 6. Decisions (answered 8 Dec 2026)

| # | Question | Decided |
| --- | --- | --- |
| 1 | Path A permissions | **Yes:** path A with its two script scopes; path B (manual deploy) as the fallback. |
| 2 | Handing the code to the extension | **Yes**, with a confirmation in the extension; copy and paste stays. |
| 3 | Wizard step 6 | Name, signature and opt-out line only; resume and profile later. |
| 4 | Gemini key in the wizard | Skippable. |
| 5 | Test mode off | A guarded switch in Settings, never in the wizard. |
| 6 | Publishing | Unlisted first. |
| 7 | Privacy policy | A GitHub Pages page in this repository. |
| 8 | Sender updates | Never silent: current and new version with a plain "what changed"; installs only on **Update**; the bundled code's hash is checked first; "Undo update" kept (§1.4). |

## 7. Build order (decided 8 Dec 2026)

**Now:** steps 1 and 3 (the visual pass and the must-fix polish), done as
the concise, systematic UI with design tokens and shared components
(`docs/design-system.md`). **After M8:** steps 2 and 4–7 (spikes, sender,
wizard, run-through, store material).

1. **Visual pass:** screenshots of every screen, light and dark, at 1280
   and 800 px plus the side panel at 320 px; turn the *(visual pass)*
   items into concrete fixes.
2. **Spikes** on a fresh personal Google account:
   - E1: the copy dialog;
   - E2: deploying from the script through the Apps Script API (default
     Cloud project, consent screen, the `/exec` URL in the response);
   - E3: `externally_connectable` from the Set up dialog.

   This decides path A and B.
3. **Polish must-fix (§4.1):**
   - wording and errors (1–3, 5);
   - the shared dialog with focus trap (6–7);
   - the table, the sender card and empty states (8–10).

   No sender change needed.
4. **Sender:** the Set up dialog, path A deploy, path B URL box, code
   hand-over; then `updateSender` and Undo update. Test mode switch if Q5
   is yes.
5. **Wizard** (§2) with real screenshots; the old setup page forwards to it.
6. **Timed run-through** with someone who has never seen Striker. The goal
   is under 10 minutes; fix whatever slowed them down.
7. **Store material:** privacy policy page, listing text, screenshots,
   promo tile, permission justifications, review notes. Then submit
   (unlisted first, if Q6).
8. **Nice-to-have (§4.2)**, in any order, between the steps above.
