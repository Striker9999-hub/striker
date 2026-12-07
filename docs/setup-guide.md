# Setting up Striker

Striker sends your outreach emails from your own Gmail at a safe pace.

It needs two things in **your** Google account:
- a Google Sheet that holds the queue, the send log, your exclusions and
  settings;
- a small script attached to that Sheet: the **sender**.

There is no Striker server, and nothing goes to the Striker developer.

Setup takes about 10–15 minutes. The extension walks you through the same
steps (Striker → Home → Setup) and saves your progress after each one.

> Screenshots are placeholders for now (`[Screenshot: …]`). They'll be
> taken from a test account with no private data
> ([the screenshot list](guide/screenshots.md)).

## The steps

### 1. Install the extension
Add Striker to Chrome and open it. Installing the extension creates
nothing in your Google account.

### 2. Create your Sheet
Create a new, empty Google Sheet at [sheets.new](https://sheets.new), or
use **Make my copy** if your Striker build offers a template Sheet. The
template already contains the script, so you can skip step 3.

<details><summary>Learn more: does the Sheet's name matter?</summary>

No. Name it anything, for example "Striker". The script works with the
Sheet it's attached to, whatever the name. Only the **tab** names matter,
and Striker creates those itself in step 4.
</details>

`[Screenshot: an empty Google Sheet, with the title field highlighted]`

### 3. Add the sender script
In your Sheet, open **Extensions → Apps Script**. Replace everything in
`Code.gs` with the sender script (`Code.js`), replace `appsscript.json`
with Striker's, then click **Save**.

<details><summary>Learn more</summary>

- **Open the script from the Sheet.** Use Extensions → Apps Script. A
  script created on its own at script.google.com can't reach the Sheet.
- **Showing appsscript.json:** Project Settings (gear) → tick "Show
  appsscript.json manifest file in editor". It lists the permissions the
  sender asks for.
- **Where the two files come from:** each sender version is published
  as a [GitHub release](https://github.com/Striker9999-hub/striker/releases)
  (tag `sender-v…`) with `Code.js` and `appsscript.json` attached. The
  template Sheet includes them too. From the source code,
  `npm run build:gas` writes them to `apps-script/dist/`.
</details>

`[Screenshot: Extensions menu → Apps Script, circled]`
`[Screenshot: the script editor with Code.gs selected]`

### 4. Create the tabs
Reload the Sheet. A **Striker** menu appears: choose **Striker → Set up /
repair**, and allow the access Google asks for.

Striker then creates its tabs:
- **Settings**
- **Queue**
- **SendLog**
- **Exclusions**
- **Outcomes**
- **Contacted**
- **QueueArchive** (sender 1.10.0: old sent and cancelled emails move here
  so the sender stays fast; Striker still reads them)

It then says it needs the web app URL. That's expected: it comes in
steps 5 and 6.

<details><summary>Learn more: "Google hasn't verified this app"</summary>

That's expected: the script is your own copy, not a published app.
Click **Advanced → Go to (your project's name)**, then **Allow**.
</details>

`[Screenshot: the Striker menu with "Set up / repair" circled]`
`[Screenshot: the "Google hasn't verified this app" screen, Advanced circled]`

### 5. Deploy the sender as a web app
In the script editor:
1. Click **Deploy → New deployment**.
2. Click the gear next to "Select type", then choose **Web app**.
3. Set **Execute as: Me** and **Who has access: Anyone**.
4. Click **Deploy**, and allow access if Google asks.

<details><summary>Learn more: why "Anyone"?</summary>

The extension calls your sender from your browser without a Google
sign-in, so the web app has to accept calls. Every call must carry your
secret connection code, and anything without it is refused, so only your
extension can use it.

"Execute as: Me" means the emails go from your own Gmail.
</details>

`[Screenshot: the New deployment dialog with Web app, Execute as: Me and Who has access: Anyone circled]`

### 6. Paste the web app URL into the Sheet
Copy the **Web app URL** from the deployment dialog. It's the address of
your own sender and ends in `/exec`. In the Sheet's **Settings** tab,
paste it into the value cell next to **WEBAPP_URL**.

<details><summary>Learn more</summary>

- WEBAPP_URL is the one cell you have to fill in: Set up / repair builds
  your connection code from it.
- Lost the URL? Deploy → Manage deployments shows it.
- Use the `/exec` address, not the `/dev` test address.
</details>

`[Screenshot: the Settings tab, WEBAPP_URL row highlighted]`

### 7. Get the connection code
In the Sheet, choose **Striker → Set up / repair** again, and copy the
**connection code** it shows. It's shown only once.

<details><summary>Learn more</summary>

- **What the code holds:** your web app URL and a secret, so the
  extension can find your sender and prove it's you.
- **"Striker is set up" without a code:** a code was made before. Striker
  → Generate new secret shows a new one, and the old one stops working.
- **It asks for the web app URL:** WEBAPP_URL is empty or wrong. Go back
  to step 6.
</details>

`[Screenshot: the connection code dialog]`

### 8. Connect, then finish in the extension
Paste the code into Striker. Then:
1. Choose your sending pace.
2. Optionally add an AI key.
3. Send yourself a test email.

Striker starts in **test mode**: only your own test addresses receive
email until you turn it off.

## Questions

**Does installing the extension create anything in my Google account?**
No. You create or copy the Sheet and its script yourself. The tabs
(Settings, Queue, SendLog, Exclusions, Outcomes, Contacted, QueueArchive) are created
when you run **Striker → Set up / repair** in the Sheet.

**Does the Sheet's name matter?**
No. Name it anything. Keep the tab names as Striker made them: the sender
finds its tabs by name.

**Can I create the tabs myself?**
You don't need to. Set up / repair creates any missing tab and header.
Running it again repairs them without touching your data.

**What is WEBAPP_URL?**
The address of your own sender. It ends in `/exec`. You'll find it under
Deploy → Manage deployments in the script editor.

**Why does the web app need "Who has access: Anyone"?**
So the extension can call it without a Google sign-in. Every call must
carry your secret connection code, and calls without it are refused.

**Google says the app isn't verified. Is that safe?**
It's your own copy of the script, not a published app, so Google can't
have verified it. Click Advanced → Go to (your project's name), then
Allow.

**I lost the connection code.**
In the Sheet, choose **Striker → Generate new secret**. Paste the new code
into Striker; the old one stops working.

**There's no Striker menu in my Sheet.**
Reload the Sheet. If it's still missing, check that the script was opened
from this Sheet (Extensions → Apps Script) and saved.

**Can I use a work or school account?**
Often not: an administrator may block web apps or scripts. A personal
Gmail account works.

**Does uninstalling the extension stop sending?**
No. The sender runs in your Google account and keeps sending whatever is
queued. Before uninstalling, either:
- click **Pause sending** in Striker; or
- in the script editor, open **Triggers** (clock icon) and delete the
  sender's trigger.
