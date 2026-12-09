# Chrome Web Store listing

Copy each block into the field of the same name in the Developer Dashboard.
Images are in `docs/store/images/` (sample data only, no real people);
regenerate them with `scripts/store-images.mjs`.

## Store listing tab

**Name:** Striker

**Summary** (max 132 characters; this one is 116):

> Write, review and pace personal job-search emails. You approve every one; they're sent from your own Google account.

**Category:** Productivity → Workflow & Planning

**Language:** English

**Description:**

> Striker helps you reach out to companies you'd like to work for. You write a small number of personal emails, review each one, and they go out at a safe pace from your own Gmail.
>
> HOW IT WORKS
> • Import your contacts from a CSV file.
> • Striker can read each company's website (only after you allow that site) and suggest one personal line per email. Or use your own template.
> • You review every email. Nothing is sent until you approve it.
> • Approved emails are sent by a small script in your own Google Sheet, through your own Gmail: on weekdays during working hours, a few minutes apart, and never more than your daily limit (at most 70 a day).
> • Track what was sent, mark replies, and keep a do-not-contact list that is always respected.
>
> YOU OWN EVERYTHING
> • There is no Striker server. The developer receives nothing: no analytics, no tracking.
> • Your lists, drafts and settings stay in your browser. Your queue and send history stay in your own Google Sheet.
> • The extension itself asks for no Google permissions. The sender is your own copy of the script; you allow it on Google's consent screen.
>
> AI IS OPTIONAL
> To draft personal lines, connect an AI provider with your own key (for example a free Google Gemini key). On free tiers the provider may use what you send to improve its products. Without a key, Striker uses your own template.
>
> SETUP IN ABOUT 8 MINUTES
> A step-by-step wizard: copy the Striker Sheet, turn on one Google setting, run Set up, and send yourself a test email.
>
> Every email carries an opt-out line by default. Striker is for a small number of personal emails you've reviewed.
>
> Privacy policy: https://striker9999-hub.github.io/striker/privacy.html
> Guide: https://striker9999-hub.github.io/striker/
> Source code and issues: https://github.com/Striker9999-hub/striker

**Images:**

| Field | File |
| --- | --- |
| Store icon (128×128) | `public/icon/128.png` |
| Screenshot 1 | `images/screenshot-1-review.png` (you approve every email) |
| Screenshot 2 | `images/screenshot-2-home.png` (sending, paced, with today's limit) |
| Screenshot 3 | `images/screenshot-3-write.png` |
| Screenshot 4 | `images/screenshot-4-welcome.png` |
| Screenshot 5 | `images/screenshot-5-setup.png` (the wizard) |
| Small promo tile (440×280) | `images/promo-small-440x280.png` |
| Marquee (1400×560, optional) | `images/promo-marquee-1400x560.png` |

**Official URL:** none. **Homepage URL:** https://striker9999-hub.github.io/striker/
**Support URL:** https://github.com/Striker9999-hub/striker/issues

## Privacy practices tab

**Single purpose:**

> Helps a job seeker write, review and send a small number of personal emails to companies, paced and sent from their own Gmail through their own Google Sheet.

**Permission justifications:**

- **storage:** Keeps the user's contact lists, drafts, profile, settings and AI key on their own computer (chrome.storage.local). Nothing is synced or sent to the developer.
- **sidePanel:** Shows a small dashboard: whether sending is running, today's count and the next step.
- **Host permission (optional_host_permissions: https://*/*):** Nothing is granted at install. When the user researches a company, Striker asks for that one site at that moment (chrome.permissions.request), then reads its homepage, About and careers pages to suggest a personal line. The user can refuse any site; Striker then uses their template.

**Are you using remote code?** No, I am not using remote code.

> All JavaScript is in the package. The file sender/sender-code.txt is the Google Apps Script sender as text. It's never run by the extension: only when the user clicks "Update sender" is it sent to the user's own Apps Script project, after a SHA-256 check.

**Data usage** (tick these; leave the rest unticked):

- [x] Personally identifiable information: names and email addresses of the user's contacts, and the user's own name and signature.
- [x] Authentication information: the user's own AI provider key, stored locally and sent only to that provider.
- [x] Personal communications: the emails the user drafts and approves.
- [x] Website content: text from company websites the user allowed.
- [ ] Health, financial, location, web history, user activity: not collected.

**Certify all three:**
- I do not sell or transfer user data to third parties, apart from the approved use cases.
- I do not use or transfer user data for purposes unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** https://striker9999-hub.github.io/striker/privacy.html

## Distribution tab

- **Visibility:** Unlisted (decision Q6). Switch to Public later.
- **Regions:** All regions.
- **Pricing:** Free.

## Notes for the reviewer (Test instructions field)

> Striker needs no account with us: there is no Striker server. To try it:
> 1. Install; the welcome page opens. "Start setup" opens the wizard.
> 2. The wizard makes a copy of a public template Sheet into the tester's own Google account and connects to its Apps Script sender. That script asks for Gmail and Sheets access on Google's own consent screen; the extension itself requests no Google scopes.
> 3. Without finishing setup, you can still import contacts (Contacts → a CSV, sample: contacts-template.csv in the package), write a template and review drafts. Sending needs the sender.
>
> Every email must be approved in Review before it is queued. Sending is capped (at most 70 a day), at least 5 minutes apart, on weekdays during working hours, with an opt-out line by default. Site access for research is requested per site at runtime.
>
> externally_connectable (https://*.googleusercontent.com/*) lets the user's own Set up dialog (an Apps Script page) send the connection code. The extension asks the user to confirm before saving it.
