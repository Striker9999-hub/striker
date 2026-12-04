# What Striker stores

Status: covers M0–M4 (5 Dec 2026). M7 adds outcomes (replies, opt-outs).

Striker has no server. Your data lives in two places you control: **this
browser** and **your own Google Sheet** (with its Apps Script). The developer
receives none of it (NFR13).

## In this browser

All of it is in `chrome.storage.local` on this device only. Nothing is synced
to other devices.

| Key | What | Why |
| --- | --- | --- |
| `geminiApiKey` | Your Gemini API key | Drafting (M6). Sent only to Google's Gemini API. |
| `sendSettings` | Daily limit, gap, sending window | Pushed to your Sheet's Settings tab. |
| `sender` | Your web app URL, the setup secret, when you connected, the last check | To call your own sender. The secret is never shown in full or logged. |
| `setupProgress`, `startingCap` | Setup wizard progress; the starting daily cap and its date | Resume setup; the later cap ramp-up (M8). |
| `contactLists` | Each imported list: name, file name, date, counts, its default time zone, when it was last checked against your Sheet | The contacts page. |
| `contacts:<list id>` | The imported contacts: email (as written, plus a lower-cased copy for comparing, plus the original cell when it was a "Name <addr>" or "mailto:" form), name, company, job title, company website, profile link, location and time zone (only the columns you matched), the row number, warnings, whether they're selected, and what your Sheet said about them | Research and drafting (M5–M6). |
| `importMappings` | Which column held which field, per set of CSV headers | Re-importing the same export needs no clicks. Holds header names only, no contact data. |

Not stored: rejected CSV rows (you can download them right after the import),
columns you didn't match, and the CSV file itself.

## In your Google Sheet

| Where | What |
| --- | --- |
| Queue tab | Each approved email: recipient, subject, body, status, times. Written only when a campaign starts (M7). |
| SendLog tab | One line per send attempt: time, queue id, recipient, status, code. |
| Exclusions tab | Your do-not-contact list (addresses and @domains). |
| Settings tab | Send settings, DEV_MODE, the allowlist, your web app URL. |
| Script properties | The setup secret, pause state, next send time. |

To check contacts against your do-not-contact list and earlier emails, the
extension sends the imported addresses to **your own** sender in batches of
500 (`checkContacts`). The sender answers only about those addresses and
never sends back the Exclusions or Queue lists.

## Sent elsewhere

- **Google Gemini** (from M6): what a draft needs, using your own key under
  Google's terms for the free tier.
- **Company websites** (from M5): ordinary page requests when you research a
  company, after you allow that site.

## Deleting it

- **One contact list:** Contacts → Delete list.
- **Everything in this browser:** Settings → Delete all data. This clears all
  the keys above.
- **Your Sheet:** delete the Sheet in Google Drive. Keep a copy of the
  Exclusions tab if you want opt-outs to stay honoured.
