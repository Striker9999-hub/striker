# Striker: Requirements Gathering v0.3

Nov 17, 2026 · @Someone

## Purpose

Striker is a free Chrome extension that helps job seekers reach company decision-makers. It imports contacts, researches each company from its public website, drafts personalized emails from the user's resume and sample email, and sends approved emails at a safe pace from the user's own Gmail, even with the browser closed.

**Design principle:** each user runs Striker on their own Google account and their own AI key. The developer runs no server and stores no user data.

**Labels:** Confirmed = explicitly requested. Proposed = recommended, still needs agreement. Deferred = planned for a later version.

## 1. Functional requirements

Functional requirements define what the user can do and what Striker must do, from setup through sending.

### 1.1 Setup and inputs

| ID | Requirement | Status | Description |
| --- | --- | --- | --- |
| FR01 | Setup wizard | Proposed | Guides the user to copy the Google Sheet + Apps Script template into their account, authorize it, connect its web-app link with a secret key, add a Gemini API key (FR02; no local model in v1), and send a test email to themselves. |
| FR02 | Bring your own AI key | Proposed | User enters their own Gemini API key (v1 supports the Gemini free tier only), stored only in their browser. Free-tier rate limits are shown and handled. |
| FR03 | Import contacts | Confirmed | Accept a CSV with email addresses and, where available, names, companies, job titles, company websites, profile URLs and the contact's location or time zone (Location, City, State/province, Country or an IANA time zone column). Each contact's time zone comes from its own columns when they settle one: a single-zone country by name, a multi-zone country (US, Canada, Australia, Brazil, Mexico, Russia, Indonesia, …) through an unambiguous state, province or city. A location naming **only** a multi-zone country gets that country's main time zone (e.g. Spain → Europe/Madrid, USA → America/New_York, Canada → America/Toronto, Australia → Australia/Sydney), labelled in the preview "<Country>'s main time zone — add a city to be exact". A state or city that doesn't settle the zone is unknown, never guessed. The user may set a default time zone per imported list for contacts without one. |
| FR04 | Validate and map columns | Proposed | Map columns, preview records, flag invalid formats, missing fields and duplicates with reasons. Format validity is not proof the mailbox exists. Never guess or generate email addresses. |
| FR05 | Extract the candidate profile | Confirmed | Extract skills, employment history, projects and achievements from a PDF or DOCX resume, inside the browser. |
| FR06 | Confirm extracted information | Proposed | Show the profile for correction. Emails use only the confirmed profile. |
| FR07 | Learn the email structure | Confirmed | Use the sample email's structure, tone, length, greeting, closing and call to action as drafting guidance. |
| FR08 | Set preferences | Proposed | Target role and seniority, opportunity type (advertised jobs, speculative outreach, or both), location eligibility, remote preference, availability, portfolio and resume links, email signature. |

### 1.2 Company and recipient research

| ID | Requirement | Status | Description |
| --- | --- | --- | --- |
| FR09 | Research companies | Confirmed | The built-in website reader fetches public company pages (homepage, About, Careers, engineering blog, product pages) and summarizes product, technology signals, engineering activity and openings. |
| FR10 | Research recipients | Confirmed | Use CSV profile URLs and public company pages to learn the recipient's role and public professional content. No inference of personality, private life or habits. |
| FR11 | Per-site permission requests | Proposed | Request access to a company's website only when researching that company. |
| FR12 | Respect source limits | Proposed | Use only publicly accessible pages. Never automate logged-in scraping of sites whose terms forbid it, such as LinkedIn. |
| FR13 | Verify the research target | Proposed | Match on company domain, name, role and profile URL. Hold ambiguous matches for review. |
| FR14 | Store research evidence | Proposed | Save source URLs, publication and retrieval dates, and notes. Label items confirmed, inferred or unknown. Distinguish current technology use from an old article or single job ad. |
| FR15 | Handle limited information | Proposed | When research is thin, draft conservatively from verified facts or mark for review. Reuse company research across contacts, with a refresh action. |
| FR31 | Find a company website | Proposed (built M5.1, 7 Dec 2026) | For a company with no website: its contacts have no Website column and only personal addresses (gmail.com and the others import flags), and the list gives a company name. Striker suggests a short list of candidate domains built from that name: the name joined, plus the hyphenated form for names of several words, on .com, .ai, .io and .co, plus the contact's country TLD when its own columns name a country. That's at most 8 per company; social and job-board sites are never candidates. Each homepage is fetched with per-site permission (FR11) and robots.txt respected, only the homepage, and run through the FR13 identity check: the company name on the homepage, no redirect to another domain, not parked or near-empty. **Few confirmations (M5.1 design W1–W3):** no match, several matches, an uncertain match or a common name sends the company's contacts to the template (FR30) automatically, without a question. Only a clear exact match (the full name on the homepage, the domain built from that name, the only candidate that passes, not a common name) is shown, on one "Found websites" list per run with "Confirm all" and a per-row untick. An unconfirmed match means the template. The optional setting "Use exact matches without asking" (off by default) uses exact matches without the list. Every email is still reviewed and approved before sending (NFR17). No search engine, LinkedIn or Gemini request is used, so the Gemini budget is untouched. Results are kept for 30 days so a run doesn't search again. |

### 1.3 Matching and email generation

| ID | Requirement | Status | Description |
| --- | --- | --- | --- |
| FR16 | Connect experience to company needs | Confirmed | Connect the user's real skills and projects to relevant company information. Goal: a conversation about opportunities in the target role. |
| FR17 | Explain the match | Proposed | Show the company fact, supporting experience, recipient relevance, location fit and unknowns such as hiring status. Both advertised roles and speculative outreach are supported; speculative emails never claim the company is hiring. |
| FR18 | Produce and revise drafts | Proposed | Editable subject and plain-text body with one or two strong connections, a low-effort call to action and a polite opt-out line. Edit, regenerate, skip; manual edits preserved. **Subjects (planned M6):** in AI mode Gemini drafts a subject per contact from the company research and the profile; in template mode (FR30) the user writes a subject template with placeholders. Both are editable in review. Checks on every subject: a warning above about 60 characters; a fake "Re:" or "Fwd:" prefix is refused; warnings for words in ALL CAPS, "!!!" and common spam words; identical subjects across many contacts in one batch are flagged. The user may add an optional example subject to the sample email (FR06), used for style only, never copied. |
| FR19 | Review before sending | Proposed | Show each draft with evidence, recipient and sender. Flag unsupported claims, placeholders, wrong names and generic or repeated content. Batch approval required before a campaign starts. |
| FR30 | Template mode | Confirmed (planned M6, not built) | An alternative to AI drafts: the user writes one email (subject and body) with placeholders `{first_name}`, `{last_name}`, `{company}`, `{job_title}` and an optional `{personal_line}`; Striker fills them per contact from the imported list (FR03). **Missing fields:** a contact missing a field the template uses is flagged; for each placeholder the user chooses to skip those contacts or use a fallback (e.g. `Hi there,` for the greeting). A raw placeholder is never sent: unknown or unfilled placeholders block approval. **Same controls as AI drafts:** per-contact review and batch approval (FR19), the opt-out line (NFR16, NFR17), the link limit (NFR06: at most 2 per email, at most 1 in the signature), the daily cap and the random gap (FR22, NFR05). **Spam risk:** when many contacts would get an identical body, review warns that identical emails raise spam risk and suggests filling `{personal_line}` (written by the user or drafted from saved research, FR14). Claims in the user's own template are the user's responsibility; text Striker adds (`{personal_line}` drafts) follows NFR01. **Fallback for weak research (planned M6):** when a company's research is Failed, None or Thin (FR15), its contacts fall back to the user's template filled with `{first_name}`, `{company}` and the other placeholders, never to the sample email, which is only a style guide (FR06). Review labels these "Template (research failed/thin)" and lets the user choose per contact: use the template, retry research later, or skip. The same opt-out line, link limits, daily cap and batch approval apply. |

### 1.4 Sending, pacing and outcomes

| ID | Requirement | Status | Description |
| --- | --- | --- | --- |
| FR20 | Continue without the browser | Confirmed | Sending runs in the user's own Google Apps Script with a Google Sheet as queue and history. Continues when the browser is closed. No central server. |
| FR21 | Campaign controls | Proposed | Start, pause, resume, cancel. After a pause is confirmed no new sends begin; an in-flight submission may finish. Sent emails appear in Gmail's Sent folder. |
| FR32 | Delete a campaign | Proposed (built 8 Dec 2026, sender 1.6.0, not yet deployed) | Next to Cancel, "Delete campaign" asks "Delete this campaign? This can't be undone." It then cancels anything still queued or scheduled and removes the campaign, its drafts and its Queue, SendLog and reply-type Outcomes rows from the extension and the Sheet. **Kept, without content:** the addresses already emailed (sent, or possibly sent) in a new Sheet tab `Contacted`, so duplicate prevention (checkContacts) still knows them; opt-outs and bounces (Exclusions, Outcomes); and SendLog send lines of the last 7 days, which the daily cap and the bounce pause count. **Forget:** an optional checkbox "Also forget these contacts (allow emailing them again)", off by default, with a warning, keeps no `Contacted` line for them; opt-outs and bounces are never forgotten. Refused while one of its emails is being sent. A campaign not yet queued (a draft batch) is deleted the same way, locally only (= discard). |
| FR33 | Send now | Proposed (built 8 Dec 2026, sender 1.8.0, not yet deployed) | On Send & track the user ticks queued or scheduled emails and chooses "Send selected now", or "Send all now". **Skipped:** the recipient's sending window, the weekday-only rule and the random gap (FR22, FR23). The first goes on the next sender run (about a minute), the rest exactly 5 minutes apart, in queue order. **Still applied:** the daily cap (selected emails over today's room stay on the normal schedule, and the confirmation says how many), the 5-minute minimum gap across all sends (Send now and scheduled), the opt-out line, the do-not-contact and content checks, the DEV_MODE allowlist and the automatic pauses. A paused sender refuses Send now until resumed. Unselected emails keep their schedule and go after the Send now ones. **Confirmation:** "Send 6 emails now? First one in about a minute, then one every 5 minutes (done around 14:30)."; recipients for whom it would be outside 08:00–20:00 or a weekend are listed with their local time, with "Keep these scheduled instead". Marked emails show "Sending now" and can be undone (back to the normal schedule) until sent. A mark applies only on the day it was made, so an email still waiting the next day returns to its window. |
| FR34 | Reply with resume | Confirmed (decided 8 Dec 2026, planned M8, not built; `docs/m8-followups-design.md` §13) | For a reply found by reply detection (FR28), especially one that seems to ask for a resume or CV, Striker offers "Prepare reply with resume". It creates a Gmail **draft** (never sends) as a reply in the same thread, to whoever replied (the contact from the Queue row, or a colleague who replied, with the contact in Cc), without quoting the reply or adding the opt-out line, with a short thank-you from a template the user edits in Profile (default "Thank you for getting back to me, {first_name}. Please find my resume attached."), the signature, and the user's resume PDF attached; the extension links straight to the draft and the user sends it in Gmail. The PDF (one file, up to 5 MB) is uploaded once in Profile and can be replaced or removed; it is kept in a Gmail draft to the user, so no new permission is needed. Only a flag that a reply asked for a resume is stored, never the reply's text. First emails, follow-ups and warm notes stay plain text without attachments or images. |
| FR22 | Randomized send interval | Confirmed | Random wait between sends, 5–6 minutes by default and never less than 5 minutes, checked by a 1-minute timer. Applies per account across all campaigns; restarts after a resume. |
| FR23 | Daily cap and sending window | Proposed | Configurable daily limit as a range **Emails per day: min / max** (sender 1.9.0, 8 Dec 2026): each day the sender picks a random total in that range, fixed for that day in the Sheet's time zone; min = max gives a fixed number. Default 40 / 40; hard max **70** (raised from 40), below the Apps Script quota of 100 recipients a day. **Counted over any 24 hours (sender 1.10.0):** the cap applies to the emails that reached Gmail in the last 24 hours (rolling), not the calendar day, so no 24 hours ever hold more than the cap whatever the time zones or Send now; the day's random total is still picked per calendar day. Above 30 a day Settings shows a gentle note: "Higher volumes from a personal Gmail can hurt deliverability. Increase gradually." When today's waiting emails won't fit in the recipients' business hours at the current gap or under today's total, Send & track says so ("About 12 emails will go tomorrow"). Weekday working hours in the recipient's time zone when known (from the contact's own columns, including a multi-zone country's main time zone when only the country is given (FR03), else the list's default time zone when there's no country at all, else `FALLBACK_TZ`, else the Sheet's time zone). Remainder carries over. **Exception:** the setup test email may be sent outside the window, because it goes only to the account owner (the recipient is fixed by the sender, not the request), has fixed content, and counts toward the daily cap (at most 3 a day). **Exception 2 (FR29, planned M8):** warm weekend notes may be sent on Saturday and Sunday, 10:00–16:00 in the recipient's time zone (decided 8 Dec 2026); that campaign type is not limited to weekdays, and no other campaign type is. The cap and gap still apply. **Exception 3 (FR33, sender 1.8.0):** emails the user explicitly chooses to Send now skip the window, the weekday rule and the random gap, after a confirmation that lists recipients outside 08:00–20:00 or on a weekend; the cap and the 5-minute minimum gap still apply. No other email is exempt. |
| FR24 | Automatic protective pause | Proposed | Pause and alert on revoked authorization or a bounce threshold (e.g. 3+ bounces in the last 20 sends). **Google's quota (sender 1.10.0):** when Gmail refuses a send for Google's own daily limit, the sender does not pause: the email stays queued, all sending holds for an hour and then retries (after checking Gmail Sent, NFR09), and the status says "Google's daily limit reached, continues automatically". `MailApp.getRemainingDailyQuota()` is not used: it needs the `script.send_mail` permission, which the sender doesn't have. **Watchdog (1.10.0):** the sender records each full trigger run; when the extension sees none for 30 minutes while an email is due or waiting for its gap, it shows a warning with what to do. **Alerts (M7, C12):** a "!" on the extension icon and the reason with what to do on Striker pages; plus an optional email from the sender to the account owner only (ALERT_EMAIL, on by default), at most one per pause, counted toward the daily cap. |
| FR25 | Track status and recover failures | Proposed | Statuses: queued, scheduled, sending, sent, failed, skipped, uncertain. Failure reasons and retry controls. Sent means accepted by Google, not delivered to the inbox. |
| FR26 | Manage exclusions | Proposed | Do-not-contact list, prior-contact detection across imported lists, and flags for multiple contacts at one company. |
| FR27 | Record outcomes | Proposed | User marks replies, positive responses, interviews, "Not now" and opt-outs. Opt-outs join the exclusion list automatically and are permanent. **Not now (sender 1.7.0):** the reply said the timing isn't right. It also marks Replied, stops any follow-up or warm note for that contact, and does not add them to Exclusions. They count as already contacted until a cooldown passes (setting, default 90 days, 30–365); then they may get one new email, only if nothing was queued or sent to them since "Not now" was marked. Shown as "Not now — can contact again on <date>". Deleting a campaign (FR32) keeps "Not now", like opt-outs and bounces. |
| FR28 | Reply detection and follow-ups | Proposed (planned M8; design `docs/m8-followups-design.md`) | The sender checks the threads of emails Striker sent and records "replied" automatically (a flag only, never content); likely auto-replies are flagged for review. One follow-up per contact, sent as a reply in the same Gmail thread, at least 4 days after the first email (optional Fridays only), from a follow-up template, after review and batch approval, within the same cap, gap and window, with the opt-out line. No new OAuth scope: the sender already holds the full Gmail scope in the user's own Apps Script project (earlier note: inbox reading is restricted only for apps Google must verify). |
| FR29 | Warm weekend note | Confirmed (planned M8, not built) | An optional second campaign type: one short, warm, non-business note per contact. **Eligible:** contacts whose first email was sent (status `sent`) and that have not bounced, have not replied (as marked by the user, FR27, since automatic reply detection is FR28, deferred), have not opted out, and are not excluded (FR26). **Never twice:** at most one warm note per contact, ever. **When (decided 8 Dec 2026, M8 design §12):** Saturday or Sunday, 10:00–16:00 in the recipient's time zone (fallback zone when unknown), for contacts whose first email went out on a Thursday or Friday. A warm note still unsent when the weekend's window ends is skipped, and the contact gets a normal follow-up instead (drafted and approved as usual); each contact gets only one second touch. This is an explicit exception to the weekday-only window for this campaign type only (FR23). **Limits unchanged:** the same daily cap (one daily total across all campaigns, hard max 70) and the same random 5–6 minute gap (FR22); batch review and approval before sending (FR19). **Drafts:** use the contact's first name and, where available, one real detail from saved research (FR14); drafts identical (or near-identical) across many contacts are flagged in review. **Opt-out:** the same opt-out line as every other email, present in every note (NFR16, NFR17; decided 7 Dec 2026). |

## 2. Non-functional requirements

Non-functional requirements set the quality, safety and operating limits Striker must meet, each with an acceptance check where one applies.

### 2.1 Research and writing quality

| ID | Requirement | Description | Acceptance |
| --- | --- | --- | --- |
| NFR01 | Factual accuracy | Every company-specific statement traces to saved evidence; every candidate claim comes from the confirmed profile. | No unsupported claims in a pilot batch. |
| NFR02 | Identity and uncertainty | Unresolved identity mismatches block sending to that contact. Unknowns stay labeled unknown. | Ambiguous test records are held. |
| NFR03 | Appropriate personalization | Professional interests only, the user's own voice, no implied personal relationship. | User approves pilot drafts for relevance and tone. |
| NFR04 | Research freshness | Research older than an agreed interval is refreshed or clearly flagged before use. | Stale test research is flagged. |

### 2.2 Deliverability and account protection

| ID | Requirement | Description | Acceptance |
| --- | --- | --- | --- |
| NFR05 | Account-safe sending | Pacing, daily cap and sending window adjust only within safe limits (hard max 70/day since sender 1.9.0, was 40; minimum 5-minute gap) and can't be turned off. | A pilot campaign never exceeds the cap or sends outside the window (the FR23 test-email exception is not a campaign email; a warm weekend note, FR29, is checked against its own Saturday–Sunday 10:00–16:00 window; an email the user chose to Send now, FR33, skips the window but never the cap or the minimum gap). |
| NFR06 | Email format | Plain text, sent (since sender 1.5.0) as multipart with a minimal HTML copy of the same text, the way Gmail's compose window sends: paragraph and line-break tags only, no images, styles, links markup, tracking pixels or remote content. Every content check runs on the plain text. No link shorteners, at most one or two links, resume attachments off by default. | Pilot emails pass a format check. |
| NFR07 | Gradual ramp-up | Default is 40/day (hard max 70 since 8 Dec 2026). The setup wizard suggests a lower starting cap for new or rarely used Gmail accounts (10/day; established accounts start at 40, adjustable up to 70) and records the date it was set. The cap is raised only while bounce and opt-out rates stay low; that rule is specified and built later (roadmap M8). | Cap increases follow the rule. |

### 2.3 Reliability

| ID | Requirement | Description | Acceptance |
| --- | --- | --- | --- |
| NFR08 | Durable progress | Save progress at every stage: research, drafting, approval, sending. | After an interruption, completed work is kept and pending work resumes. |
| NFR09 | Duplicate prevention | Never resend a confirmed send. Uncertain outcomes are checked against the Sent folder or held, never blindly retried. | Interruption tests produce no duplicate sends. |
| NFR10 | Independent execution | Sending works with the browser closed. | A pilot campaign continues after the browser closes. |
| NFR11 | Provider constraints | Respect Apps Script and Gmail quotas; bounded retries for temporary errors; clear permanent errors and recovery steps on revoked authorization. | Simulated quota and auth errors pause with clear guidance. |

### 2.4 Security, privacy and compliance

| ID | Requirement | Description | Acceptance |
| --- | --- | --- | --- |
| NFR12 | Account and data protection | Minimum permissions; Apps Script web app requires the setup secret; AI keys stored only in the browser; no keys or full email bodies in logs. | Requests without the secret are rejected. |
| NFR13 | No central data collection | The developer receives no resumes, contacts, drafts or keys. Any error reporting is anonymous and opt-in. | Network review shows no data sent to the developer. |
| NFR14 | Retention and deletion | Document what is stored in the browser and the user's Sheet, what goes to the AI provider, and how to delete it all. Keep only the minimum needed to honor opt-outs. Deleting a campaign (FR32) keeps only addresses already emailed (no content) and opt-outs and bounces; the user can also forget those addresses, except opt-outs and bounces. | Delete-all removes user data. |
| NFR15 | Untrusted content | Fetched pages and uploaded files are data, not instructions; they can't change recipients, settings or sending controls. | Instruction-like text in a test page has no effect. |
| NFR16 | Legal basis | Truthful sender identity (since sender 1.5.0 the From display name is the first line of the user's signature, so name and signature match), an opt-out in every email, prompt opt-out handling, and only the personal data each email needs. **Opt-out line (editable since sender 1.7.0):** the user writes it in Profile, under the signature; the default is "If the timing isn't right, just let me know and I'll hold off for now." It can't be empty (one line, words, at most 200 characters) and must tell the reader that a reply stops further emails; the extension warns, gently, when it seems not to. It is added on its own line after the signature of every email: first emails, follow-ups and warm notes. The extension sends it with each email; the sender stores it on the Queue row (column `optOutLine`, covered by the content hash) and refuses to queue or send a body that has neither that line nor a built-in one. The built-in lines stay accepted, so emails queued earlier still send: the 1.7.0 default, the 1.5.0 line ("If this isn't relevant, just let me know and I won't follow up.") and the earlier "no thanks" line. Any reply asking to stop is handled as an opt-out (FR27). **Turning it off (user's decision, 9 Dec 2026, sender 1.12.0):** Settings → Your email has "Add an opt-out line to every email", on by default. When off, a one-line note says that emails without an easy opt-out get more spam reports; emails queued from then on carry `OPT_OUT_OFF` ("-") as their line, which the sender stores and hashes like any line and which waives the check. Emails already queued keep their line. Opt-out replies are still handled (FR27). **One edited email (sender 1.13.0):** editing a queued email, removing the line is a warning; after a confirm that one row is saved with `OPT_OUT_OFF` and sent exactly as written. | Every pilot email has an opt-out unless the user turned the line off. |
| NFR17 | Abuse prevention | No setting allows unreviewed sending or sending above the cap. The opt-out line can be turned off only by the user's explicit setting (NFR16, since sender 1.12.0). | Attempts to bypass are blocked. |

### 2.5 Store, usability and maintenance

| ID | Requirement | Description | Acceptance |
| --- | --- | --- | --- |
| NFR18 | Chrome Web Store compliance | Single purpose (job-search outreach), minimum permissions, published privacy policy, data-use disclosure, justification for each permission. | Passes store review. |
| NFR19 | Transparency | Open-source code, per-permission documentation, versioned Apps Script templates with an update path. | Docs cover every permission. |
| NFR20 | Setup usability | A non-expert completes setup in about 15 minutes or less. | Tested with 3–5 people other than the developer. |
| NFR21 | Clear controls | Visible progress, next scheduled send time, pause/cancel always reachable, understandable errors, keyboard access. **Concise, systematic UI (8 Dec 2026, `docs/design-system.md`):** one set of design tokens and shared components on every screen; one layout (title, one-line hint, primary action top right) with at most one primary button; one short hint per screen with longer text behind "Learn more" or ⓘ; buttons that say what happens; plain words (Test mode, not DEV_MODE) and no raw error codes (they stay behind "Details for support"); a sender update shown as one action, not a version number; status always a Chip with words; numbers right-aligned; one date format; destructive actions red and confirmed in the app's own dialog, which keeps focus inside it. | A tester runs a small campaign unaided. No browser confirm box, developer term or raw error code appears on screen. |
| NFR22 | Capacity and rate limits | CSV size targets set after a pilot. Drafting pauses and resumes when the Gemini free-tier limit is hit. One failed contact never fails the batch. **Gemini quota budget (M5/M6):** the free tier may allow only about 20 requests a day, below the 40/day sending cap, so research and drafting are planned around requests, not contacts: several contacts per request, company research saved once and reused for every contact at that company (FR15), a remaining-requests estimate shown before a batch starts and as it runs, and, when the quota runs out, an offer to finish the remaining contacts in template mode (FR30) or wait until the quota resets. | A forced failure affects only its contact. A 40-contact batch fits the stated daily request budget, or Striker says before starting how many contacts it can draft today. |
| NFR23 | Compatibility and maintainability | Confirmed Chrome version support; research, drafting and sending testable separately; diagnostic logs without unnecessary personal data. | Each component has its own tests. |

## 3. Success measures

Success is measured by qualified conversations, positive replies and interviews. Quality is tracked through bounce rate, opt-out rate, incorrect personalization and the share of drafts users rewrite.

## 4. Decisions

Decided on 17 November 2026:

- **Open source:** yes, published on GitHub.
- **AI provider in v1:** Gemini free tier only.
- **Opportunity type:** both advertised jobs and speculative outreach.
- **Fixed safety maximums:** 40 emails a day (also the default) and a random 5–6 minute gap between sends, never under 5 minutes. These replace the earlier 50/day and 4-minute values. **Changed 8 Dec 2026 (sender 1.9.0):** the hard maximum is 70 a day, set as a daily range (min / max); the default stays 40, the gap and window are unchanged.

Decided on 2 December 2026 (M3 design review):

- **Test email outside the window:** allowed, as the only exception to the sending window (FR23). Owner only, fixed content, counts toward the daily cap.
- **Owner address:** the sender adds the `userinfo.email` scope to read the account owner's address for the test email.
- **Starting cap:** the wizard suggests 10/day for new or rarely used Gmail accounts (max 40; 70 since 8 Dec 2026) and records the date. The ramp-up rule (NFR07) moves to M8.
- **AI in v1:** Gemini only; "local model" removed from FR01.
- **Connection:** one connection code (URL + secret) with a two-field fallback. The Settings tab is the source of truth for send settings; the extension pushes on Save and asks when the two differ.
- **Template owner and release process:** deferred to the release stage.

Decided on 5 December 2026 (contact import):

- **Worldwide recipients:** contacts carry their own IANA time zone, read
  from a location or time zone column (FR03). Multi-zone countries map only
  through an unambiguous state, province or city; unclear locations are
  flagged and fall back to the list's default time zone, then `FALLBACK_TZ`,
  which stays the Sheet-wide last resort (FR23).

Decided on 6 December 2026 (M4 profile and M6 planning):

- **Resume, sample email, preferences (FR05–FR08):** resume text is read in
  the browser and structured by Gemini with the user's key; every item
  carries a quote checked against the resume, and the user confirms the
  profile. Obvious contact details (phone, email, street address, date of
  birth) are removed before the text is sent, and the user sees what was
  removed. A one-time notice must be accepted first. Only the confirmed
  profile is kept; the file and its text are discarded. One sample email,
  structure detected locally, tone picked by the user. At most 1 link in
  the signature and 2 per email.
- **Template mode (FR30), planned for M6:** the user's own email with
  placeholders, filled per contact, with the same review, approval,
  opt-out, link, cap and gap rules as AI drafts.
- **M6 plan notes (6 Dec 2026):** contacts whose company research is
  Failed, None or Thin fall back to the template (FR30), never the sample
  email; review labels them "Template (research failed/thin)" with use
  template / retry research later / skip per contact. Subjects (FR18):
  drafted per contact in AI mode, a subject template in template mode,
  editable in review, with length, fake Re:/Fwd:, ALL CAPS, "!!!",
  spam-word and identical-subject checks, and an optional example subject
  in the sample email for style only.
- **Weekend days in Settings:** shown disabled with a note that weekends
  are only for warm weekend notes (FR29, M8). Sending rules unchanged.
- **Gemini quota (NFR22), planned for M5/M6:** the free tier may be about
  20 requests a day, below the 40 emails a day cap. Research and drafting
  batch several contacts per request, reuse company research, show the
  remaining quota, and offer template mode (FR30) when it runs out.

Decided on 6 December 2026 (M5 research, `docs/m5-research-design.md`):

- **R1–R10 accepted as recommended**, including
  `optional_host_permissions: ["https://*/*"]` in the manifest (nothing
  granted at install; one site prompt per research batch, access removed
  after each company).
- **Identity (FR13):** the company-name check ignores legal suffixes,
  case and punctuation and accepts a shorter form of the list's name;
  held companies can be confirmed together ("Confirm all checked").
- **Quota (NFR22):** one daily Gemini counter shared by research and
  drafting; estimates show both parts and today's usage.
- **Backlog:** reading the company's own Greenhouse/Lever job board page.

Decided on 6 December 2026 (M6 drafting, `docs/m6-drafting-design.md`):

- **D1–D14** as recommended, with these changes: contacts at companies
  not yet researched get two actions per company, "Research first" or
  "Use template" (D4); drafting uses `flash` and falls back to
  `flash-lite` after a timeout (D11); approval is blocked until every
  unsupported term is fixed or explicitly accepted, flag by flag (D12);
  a batch may hold up to 3 days of the daily cap, with an estimated send
  schedule (D14). Approval queues the batch in the Sheet through
  `addToQueue`, with DEV_MODE still applying (D2).

Decided on 5 December 2026 (backlog, not built):

- **Warm weekend note (FR29), planned for M8:** one warm, non-business note
  per eligible contact, never twice; Friday–Sunday daytime in the recipient's
  time zone, as an explicit exception to the weekday-only window for this
  campaign type only; same cap, gap, and review-and-approve rules; first name
  plus one real researched detail; identical drafts flagged; a softer opt-out
  line kept in every note. "Replied" means marked by the user (FR27) until
  reply detection (FR28) exists.
