# M6 – Drafting and review: design

Status: **proposed, 6 Dec 2026**, waiting for decisions D1–D14 (§14).
Covers FR16–FR19 (with the FR18 subject rules), FR30 template mode with
the weak-research fallback, and the NFR22 quota plan. Builds on M4 (profile,
sample email, preferences) and M5 (company research).

## Goals

- One draft per selected contact: an **AI draft** when the company's
  research is good enough, otherwise the user's **template**.
- Every company statement traces to a saved research fact; every claim
  about the user comes from the confirmed profile (NFR01).
- Nothing is queued without review and batch approval (FR19, NFR17).
- Drafting fits the Gemini free tier (about 20 requests a day, shared with
  research): several contacts per request, an estimate before starting.

## 1. Where it runs

A **Drafts page** (`drafts.html`), like the Research page: a full tab, so a
batch can be reviewed side by side with its evidence. Entry points:
- the side panel gains a "Drafts" section (counts by state, "Open drafts");
- the Research page gets "Draft emails for these companies".

The page must stay open while Gemini drafts (same reason as research: an
extension page, not the service worker, so Chrome doesn't stop it).

## 2. Who gets a draft, and which kind

Contacts selected for campaigns (M4) that are not excluded or already
contacted according to the Sheet. Per contact, by its company's research:

| Research | Draft | Label in review |
| --- | --- | --- |
| Ready, fresh (≤ 30 days) | AI | AI draft |
| Ready, stale (> 30 days) | see **D3** | AI draft · research from 3 Oct |
| Thin, None, Failed, no website | Template (FR30) | Template (research failed/thin) |
| Held (identity unresolved) | none: blocked (NFR02) | Held: check the company in Research |
| Not researched | none until researched, or template (**D4**) | Not researched |

For "Template (research failed/thin)" contacts the user chooses per
contact: **use template**, **retry research later** (the contact leaves the
batch and its company stays ticked on the Research page), or **skip**.
The sample email is never used as a fallback: it is a style guide only.

## 3. What Gemini gets for an AI draft

Per request (§8), once:
- **The user:** the confirmed profile (skills, jobs and highlights,
  projects, achievements, education), each item with an id; preferences
  (target roles, seniority, opportunity type, locations and remote
  preference, availability).
- **Style:** the tone, the sample's length (words, paragraphs, sentence
  length) and its call to action. Not the sample's text (**D5**).
- **Rules:** see §4.

Per company in the request:
- its research facts with ids, labels (confirmed / inferred / unknown),
  kinds and dates. Unknowns ("hiring status unknown") are included so the
  draft doesn't guess.

Per contact:
- an id, the company, and the job title (**D6**). **Not** the name or email
  address: the greeting with `{first_name}` is filled locally from the
  sample's greeting pattern, and the body never needs the name.

Page text is not sent again: drafting uses only the saved facts.

## 4. What Gemini returns and how it's checked

Structured output, one entry per contact id:

- `subject`
- `body`: the middle of the email only. Striker adds the greeting,
  closing, signature and opt-out line itself (§5).
- `connections`: 1–2 items `{ fact_id, profile_ids[], why }` (FR16): the
  company fact and the user's experience it connects to.
- `match` (FR17): recipient relevance (from the title), location fit, and
  unknowns it had to leave open.

The system text says: use only the facts and profile items given; one or
two strong connections; a low-effort call to action in the sample's style;
no claims of a relationship; never say the company is hiring unless a
confirmed, fresh opening fact says so; no links; plain text.

Local checks on every AI draft (shown as flags in review, §9):
- **Connections:** every `fact_id` and `profile_id` must exist; a draft
  with no valid connection is flagged "No supported connection".
- **Unsupported claims (NFR01):** numbers and capitalised terms (names,
  products, technologies, employers) in the subject and body must appear
  in the facts used, the profile, preferences, or the company name (the
  same check as M5's "beyond the quote"). Anything else is flagged
  "Unsupported: AGPL", for the user to fix or accept.
- **Hiring claims (FR17):** phrases like "your open role", "you're hiring",
  "the position you posted" when there is no confirmed opening fact
  younger than 60 days: **blocking** until edited.
- **Inferred facts:** a draft that relies on an inferred fact shows its
  reason ("post from March 2024").

## 5. Putting the email together

```
{greeting}                 ← sample pattern, e.g. "Dear {first_name}," (filled locally)

{body}                     ← Gemini (AI) or the template (FR30)

{closing}                  ← from the sample, e.g. "Best regards,"
{signature}                ← from preferences (at most 1 link)

{opt-out line}             ← always added, can't be removed (NFR16/17)
```

- No first name in the list: the greeting falls back to a neutral form of
  the pattern ("Hello,"), or the user's choice (**D7**).
- Links: at most 2 per email and 1 in the signature (NFR06). Portfolio and
  resume links come only from preferences. No tracking, no shorteners.
- The result must pass the sender's own checks (subject length, no line
  starting with `=`/`+`/`-`/`@`, opt-out present), so the Sheet never
  rejects an approved email.

## 6. Template mode (FR30)

- **Where:** a new "Template" section on the Profile page, next to the
  sample email: a subject template and a body template (greeting to
  closing). Striker adds the signature and opt-out line, as for AI drafts
  (**D8**).
- **Placeholders:** `{first_name}`, `{last_name}`, `{company}`,
  `{job_title}`, `{personal_line}`. Unknown placeholders are refused when
  saving.
- **Missing fields:** per placeholder the user sets a fallback (e.g.
  "there" for `{first_name}`, giving "Hi there,") or "skip contacts
  without it". A raw placeholder never reaches the queue: it blocks
  approval.
- **`{personal_line}`:** empty by default (the line is removed). Per
  contact the user can type one, or ask Gemini to draft one from saved
  research (**D9**; costs requests, only for companies with facts).
- **Spam risk:** when many contacts in a batch get an identical body,
  review warns and suggests `{personal_line}`.
- **When the quota runs out** (NFR22): the remaining contacts can be
  finished in template mode, or wait for the reset.

The template is stored in `chrome.storage.local` only. (Your
`my-template.txt` stays outside Striker and git; you paste it into the
Template section.)

## 7. Subjects (FR18)

- AI mode: Gemini writes one per contact, guided by the optional example
  subject (below). Template mode: the subject template, filled.
- Both editable in review.
- Checks on every subject:
  - more than about 60 characters: warning;
  - a fake "Re:" / "Fwd:" / "Fw:" prefix (any case, also "RE :"):
    **refused** (blocking);
  - words in ALL CAPS (4+ letters, not a known acronym from the facts or
    profile like "AWS"), "!!!" or repeated "!"/"?": warning;
  - common spam words ("free", "guaranteed", "urgent", "act now", "100%",
    "winner", "$$$", …): warning;
  - the same subject for many contacts in one batch (more than 3, or more
    than half the batch): warning on each.
- **Example subject:** an optional field in the sample email section, used
  for style only (length, tone), never copied.

## 8. Quota plan (NFR22)

- **Contacts per request:** up to 5, grouped by company so a company's
  facts are sent once per request (**D10**). Profile and rules are sent
  once per request.
- **Model:** `flash` for drafting (writing quality matters more than for
  research; **D11**).
- **One shared counter** with research (M5): the estimate before drafting
  shows "Drafting: about 8 requests (40 contacts, 5 per request). Used
  today: 13 of your 20." Template drafts cost nothing.
- **Running out:** drafting stops before the budget; finished drafts are
  kept; the rest are offered in template mode or left for after the
  reset.
- **Failures:** like research: a timeout splits the batch; an unusable
  answer retries contacts one by one; a contact that still fails can be
  regenerated later or switched to the template. One failed contact never
  fails the batch.
- **Regenerate** one draft: 1 request, shown on the button
  ("Regenerate · 1 request").
- The run summary shows requests by reason, model and times, as for
  research.

## 9. Review (FR19)

One list per batch, grouped by company. Each draft shows:
- recipient (name, email, title) and sender (your name and Gmail);
- the label: AI draft / Template / Template (research failed/thin);
- subject and body, editable in place; the assembled email preview;
- evidence: the facts used (quote, link, page date, read date, label) and
  the profile items used; the match explanation (FR17);
- flags: blocking ones first.

**Blocking** (approval disabled until fixed or the contact is skipped):
raw placeholder; fake Re:/Fwd:; hiring claim without a fresh opening; more
than 2 links (or more than 1 in the signature); empty subject or body; held
company; a check the sender would reject.

**Warnings** (shown, approval allowed): unsupported terms; inferred facts;
stale research; subject length, caps, "!!!", spam words; identical subjects
or bodies; the greeting's name doesn't match the contact's first name.

**Actions per draft:** edit; regenerate (AI, asks before replacing manual
edits); switch to template; skip; for weak research: retry research later.
Manual edits are kept and marked "Edited".

**Batch approval:** "Approve N emails" is enabled when no draft has a
blocking flag. It asks for one confirmation ("I've reviewed these N
emails"), records the approval time, and then queues them (**D2**).

## 10. After approval

**D2** decides whether M6 queues approved emails in the Sheet (through the
sender's existing `addToQueue`, with the batch id and approval time) or
stops at an approved batch saved in the browser, with queueing in M7.
Either way: DEV_MODE and the allowlist in the Sheet still apply, and the
sender re-checks every item.

## 11. Storage and privacy

- `template`: subject and body templates, fallbacks, saved date.
- `sampleEmail` gains `exampleSubject` (optional).
- `drafts:<batchId>`: one batch: per contact its mode, subject, body,
  edited flag, connections (fact and profile ids), flags, state (draft,
  skipped, approved, queued), and the request it came from. About 3 KB per
  draft.
- `draftIndex`: batch id → counts and dates, for the page and side panel.
- Sent to Gemini: the confirmed profile, preferences listed in §3, the
  tone and sample shape, company facts, contact job titles (**D6**). Never
  contact names, email addresses, the template, or the sample text.
- `docs/data.md` gains these keys; "Delete all data" removes them.
- No email bodies in logs (NFR12).

## 12. Tests

- Assembly: greeting pattern and fallback, closing, signature, opt-out
  always present, link limits, sender checks pass.
- Checks: unknown fact/profile ids, unsupported terms, hiring claims with
  and without a fresh opening, subject rules (each), identical subjects
  and bodies, wrong name in greeting.
- Template: placeholders, unknown placeholders refused, fallbacks, skip,
  `{personal_line}` removal, no raw placeholder ever approved.
- Routing: Ready / stale / Thin / None / Failed / held / not researched.
- Quota: contacts per request, grouping by company, estimate, budget stop,
  timeout split, regenerate cost; names and emails never in a prompt.
- Review page: edit kept on regenerate prompt, skip, retry research later,
  blocking flags disable approval, approval records time (and queues, D2).

## 13. Plan

1. Template section (Profile page), example subject, storage, checks.
2. Subject and body checks; email assembly (pure, shared with tests).
3. Routing contacts to AI / template / blocked; batch storage.
4. Gemini drafting: prompt, schema, connection and claim checks, batching
   by company, quota and failures.
5. Drafts page: generate, estimate, progress, run summary.
6. Review: evidence, flags, edit / regenerate / switch / skip / retry later.
7. Batch approval (and queueing, D2); side panel and Research entry points;
   `docs/data.md`.
8. In-browser run with a real key on a few contacts (DEV_MODE on).

## 14. Decisions

Recommendations first.

- **D1 – Drafts page.** A full-tab Drafts page (recommended), not the side
  panel.
- **D2 – Queueing in M6.** Approval queues the batch in the Sheet through
  the existing `addToQueue` (recommended: the sender already supports it,
  DEV_MODE protects testing, and M7 adds progress, pause and outcomes);
  or stop at an approved batch and queue in M7.
- **D3 – Stale Ready research.** Draft with AI and flag "research from
  <date>" (recommended), or send those contacts to the template until
  refreshed.
- **D4 – Not researched yet.** Leave out of the batch with "Research
  first" (recommended), or use the template.
- **D5 – Sample text to Gemini.** Send only its shape, tone and call to
  action (recommended: the sample's facts can't leak into drafts), or the
  full text marked "style only".
- **D6 – Job title to Gemini.** Send the contact's job title, not name or
  email (recommended: it makes the email relevant to the recipient), or
  send nothing about the contact.
- **D7 – No first name.** Greeting falls back to the pattern without the
  name ("Hello,") (recommended), or the template-style fallback the user
  sets once.
- **D8 – Template scope.** Template covers greeting to closing; Striker
  adds signature and opt-out (recommended, so links and opt-out stay
  checked), or the template is the whole email and only the opt-out is
  added.
- **D9 – `{personal_line}` by Gemini.** Offer "Draft personal lines" for
  template contacts whose company has facts (recommended, costs requests,
  shown in the estimate), or typed by the user only.
- **D10 – Contacts per request.** Up to 5, grouped by company
  (recommended), or a different number.
- **D11 – Drafting model.** `flash` (recommended), or `flash-lite` as for
  research to save time.
- **D12 – Unsupported terms.** Flag as a warning for the user to fix or
  accept (recommended), or block approval until fixed.
- **D13 – Approval.** One batch confirmation after reviewing (recommended),
  or a tick per draft before "Approve" is enabled.
- **D14 – Batch size.** One batch is at most the remaining daily cap
  (e.g. 40) so an approved batch can go out over the next working day
  (recommended), or any size, queued over several days.
