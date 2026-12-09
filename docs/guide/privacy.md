# Privacy and your data

Last updated: 9 December 2026.

Striker is a Chrome extension that helps a job seeker write, review and
send a small number of personal emails from their own Gmail.

## No Striker server

There is no Striker server. The developer receives nothing from you: no
analytics, no telemetry, no copies of your contacts or emails.

## What is stored where

- **In your browser** (`chrome.storage.local`): contact lists, your
  profile, drafts, settings and your AI key. Removed by Settings → Your
  data → **Delete all data**, or by removing the extension.
- **In your own Google Sheet and Gmail:** the send queue, the send log,
  outcomes (replied, bounced…), the do-not-contact list, and the emails
  you sent. Only you have access. Removed by deleting the Sheet (keep its
  Exclusions tab if you want opt-outs honoured later).

## What is sent elsewhere

- **To the AI provider you connect** (for example Google Gemini, with your
  own key): resume text with contact details removed, contact names and
  job titles, research about their company, and drafts. On free tiers the
  provider may use this to improve its products, and people may read it;
  see your provider's terms. Without an AI provider, Striker uses your own
  template only.
- **Company websites:** Striker reads a company's homepage, About and
  careers pages only after you allow that site.
- **Your Google account:** the sender script in your Sheet sends the emails
  you approved through your Gmail. The extension itself asks for no Google
  permissions.

## Limited use

Your data is used only to help you write and send these emails. It is
never sold, never shared with anyone else, and never used for ads.

## Questions

[Open an issue on GitHub](https://github.com/Striker9999-hub/striker/issues).
