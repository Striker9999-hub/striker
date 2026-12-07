# Stopping and uninstalling

**Removing the Striker extension does not stop emails already in the
queue.** The sender is a small script in your own Google Sheet. It runs
every minute in Google's cloud, whether Chrome is open or not.

## Pause sending

Use either of these. Queued emails stay queued, and nothing is sent until
you resume.

- **In Striker:** Send & track → **Pause**.
- **In your Sheet** (works without the extension): menu **Striker →
  Pause sending**. Resume with **Striker → Resume sending**.

<details><summary>Learn more: no Striker menu in the Sheet?</summary>

Reload the Sheet. The menu appears a few seconds after it opens. If it
still doesn't, your sender is older than 1.10.0. Turn it off instead
(below), or update it first.
</details>

## Turn the sender off, keep the Sheet

1. In your Sheet, open **Extensions → Apps Script**.
2. Click **Triggers** (the clock icon on the left).
3. On the `strikerTick` row, open the ⋮ menu → **Delete trigger**.

Nothing runs after that, and nothing is sent. Your Sheet, its queue and
its send log stay as they are. **Striker → Set up / repair** installs the
trigger again if you want to restart.

## Remove everything

1. Turn the sender off (above).
2. Delete the Sheet in Google Drive. The script inside it goes with it.
   Empty the Drive trash if you want it gone right away.
3. Remove the script's access to your Google account:
   [myaccount.google.com/connections](https://myaccount.google.com/connections)
   → the sender script's entry → **Delete all connections**.
4. In Striker: Settings → **Delete all data**, then remove the extension
   from Chrome (`chrome://extensions` → Striker → Remove).

## What stays afterwards

- Emails already sent stay in your Gmail **Sent** folder, like any email
  you wrote yourself.
- The send log, the do-not-contact list and the outcomes are in the Sheet,
  and go when you delete it.
- Nothing is kept anywhere else: Striker has no server.

## If emails keep going out

- Check that you paused the **right Sheet**. Show status in its Striker menu
  should say "Paused by you."
- Delete the trigger (above): that stops the sender completely.
- Removing the script's access (step 3 above) also stops it: Gmail refuses
  its sends.
