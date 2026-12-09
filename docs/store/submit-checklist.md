# Submitting Striker to the Chrome Web Store

What you do by hand, in order. The texts and images are in
[listing.md](listing.md) and `images/`.

## 1. Developer account (once)

1. Pick the Google account that will own the listing. Its name is shown
   publicly as the publisher, so use the Striker project account, not your
   personal one.
2. Turn on 2-Step Verification for that account (myaccount.google.com →
   Security). The dashboard requires it.
3. Open https://chrome.google.com/webstore/devconsole and register. The
   fee is a one-time US$5.
4. Account tab: set the publisher name ("Striker") and a contact email,
   and verify that email.

## 2. Build the upload

```
npm ci
npm run build:gas
STRIKER_STORE=1 npm run zip:store
```

Upload `.output/striker-<version>-chrome.zip`. The store build leaves out
the manifest `key`, because the store assigns its own. Never upload the
e2e test build (`.e2e-test-build/`).

## 3. Create the item

1. Dashboard → **New item** → upload the zip.
2. **Store listing** tab: paste the name, summary, description, category
   and language from listing.md; upload the icon, the 5 screenshots and
   the small promo tile (the marquee is optional).
3. **Privacy practices** tab: single purpose, the three permission
   justifications, "No remote code" with its explanation, the four data
   types, the three certifications, the privacy policy URL. All in listing.md.
4. **Distribution** tab: Unlisted, all regions, free.
5. **Test instructions**: paste "Notes for the reviewer".
6. **Submit for review.** A first review often takes a few days, longer for
   broad host permissions. Google emails the publisher account.

## 4. After the first upload: the store id

The store gives the item its own id, not `iecakieblnmcemfmpaklblnbmgmpnaij`.
Store installs can't receive the code from the Set up dialog until the
sender knows that id. Copy and paste of the code works meanwhile.

1. Dashboard → your item → **Package** → **View public key**. Send me the
   item id and the public key.
2. I'll then:
   - add the id to `EXTENSION_IDS` (`shared/setupHandoff.ts`), which needs a
     sender version bump (one-click update for users);
   - make the store's public key the manifest `key`, so GitHub installs and
     store installs share one id from then on.

## 5. If the review asks questions

- **Why `https://*/*`?** It's optional and asked per site at runtime, for
  company research only. A short screen recording of the per-site prompt
  helps.
- **Spam policy:** every email is reviewed and approved by the user before
  it's queued; there's a hard daily cap and an opt-out line.
- **Gmail access:** the extension has none. The user's own Apps Script copy
  sends mail, authorised on Google's consent screen.
- **Remote code:** none; `sender/sender-code.txt` is data for the user's own
  Apps Script, sent only on "Update sender" after a hash check.

## 6. Every later release

Bump the version in `package.json`, then build with `npm run zip:store` and
upload it under **Package → Upload new package**. Store users get the update
automatically after review.
