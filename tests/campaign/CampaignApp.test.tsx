// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { CampaignApp } from "@/entrypoints/campaign/CampaignApp";
import type { ListQueueResult, QueueItemView } from "@/shared/types";
import { connectSender } from "@/utils/connection";
import { OPT_OUT_LINE } from "@/shared/optout";
import { loadBatch, saveBatch } from "@/utils/draftStore";
import { loadContacts, saveNewList } from "@/utils/contacts";
import { savePreferences } from "@/utils/profileStore";
import { CODE, fakeTransport, status } from "../utils/fakeSender";
import { row } from "../helpers/queueRows";


const S14 = status({ version: "1.4.0" });
const list = (items: QueueItemView[], outcomes: ListQueueResult["outcomes"] = []) => ({ ok: true, data: { items, outcomes } });
const ITEMS = [
  row({ id: "s", to: "sent@x.co", status: "sent", sentAt: "2026-12-07T02:00:00.000Z" }),
  row({ id: "q", to: "queued@x.co" }),
  row({ id: "f", to: "failed@x.co", status: "failed", statusReason: "invalid recipient" }),
  row({ id: "o", campaignId: "old", to: "old@x.co", status: "skipped", statusReason: "cancelled", approvedAt: "2026-12-01T01:00:00.000Z" }),
];

beforeEach(async () => {
  fakeBrowser.reset();
  fakeTransport([]);
  await connectSender({ code: CODE });
});
afterEach(cleanup);

describe("Campaign page (M7)", () => {
  it("syncs bounces once, then lists campaigns newest first with status words and reasons", async () => {
    const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
    render(<CampaignApp />);
    const sections = await screen.findAllByRole("heading", { level: 2, name: /^Campaign of/ });
    expect(sections.map((h) => h.textContent)).toEqual([expect.stringMatching(/7 Dec/), expect.stringMatching(/1 Dec/)]);
    expect(screen.getByText(/1 of 3 sent · 1 failed · 1 waiting/)).toBeTruthy();
    expect(screen.getByText("Gmail said the address is invalid")).toBeTruthy();
    expect(screen.getByText("Campaign cancelled")).toBeTruthy();
    expect(t.calls.map((c) => c.body?.action)).toEqual(["getStatus", "syncBounces", "listQueue"]);
  });

  it("removes and restores one email, then reloads", async () => {
    const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
    const user = userEvent.setup();
    render(<CampaignApp />);
    const removed = row({ id: "q", to: "queued@x.co", status: "skipped", statusReason: "removed by user" });
    t.replies.push({ ok: true, data: removed }, { ok: true, data: S14 }, list([ITEMS[0]!, removed, ITEMS[2]!, ITEMS[3]!]));
    await user.click(await screen.findByRole("button", { name: "Remove: email to queued@x.co" }));
    expect(await screen.findByText(/Removed the email to queued@x.co/)).toBeTruthy();
    expect(screen.getByText("Removed by you")).toBeTruthy();
    expect(t.calls.at(-3)?.body).toMatchObject({ action: "removeQueued", payload: { id: "q" } });
    t.replies.push({ ok: true, data: ITEMS[1] }, { ok: true, data: S14 }, list(ITEMS));
    await user.click(screen.getByRole("button", { name: "Restore: email to queued@x.co" }));
    expect(await screen.findByText(/queued again/)).toBeTruthy();
  });

  it("cancels a campaign after confirming, naming how many emails are skipped", async () => {
    const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
    const user = userEvent.setup();
    render(<CampaignApp />);
    const cancel = await screen.findByRole("button", { name: "Cancel campaign" });
    await user.click(cancel);
    await user.click(within(screen.getByRole("dialog", { name: "Skip the email not sent yet?" })).getByRole("button", { name: "Keep sending" }));
    expect(t.calls.some((c) => c.body?.action === "cancel")).toBe(false);
    t.replies.push({ ok: true, data: { cancelled: 1 } }, { ok: true, data: S14 }, list(ITEMS));
    await user.click(cancel);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Skip 1 email" }));
    expect(await screen.findByText(/Campaign cancelled: 1 email skipped/)).toBeTruthy();
    expect(t.calls.find((c) => c.body?.action === "cancel")?.body).toMatchObject({ payload: { campaignId: "c1" } });
  });

  it("says when today's emails won't fit in business hours (sender 1.9.0)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T16:00:00Z")); // Monday 16:00 in London: about 11 fit
    try {
      const items = Array.from({ length: 23 }, (_, i) => row({ id: `r${i}`, to: `r${i}@x.co` }));
      fakeTransport([{ ok: true, data: status({ version: "1.9.0", dailyCap: 70 }) }, { ok: true, data: { added: [] } }, list(items)]);
      render(<CampaignApp />);
      expect(await screen.findByText(/^About 12 emails will go tomorrow/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  describe("Send now (sender 1.8.0)", () => {
    const S18 = status({ version: "1.8.0" });
    /** Monday 7 Dec 2026, 13:00 in London: 22:00 in Tokyo. */
    const NOW = new Date(Date.UTC(2026, 11, 7, 13, 0, 20));
    const WAITING = [
      row({ id: "s", to: "sent@x.co", status: "sent", sentAt: "2026-12-07T02:00:00.000Z" }),
      row({ id: "a", to: "ana@x.co", recipientTimeZone: "Europe/London" }),
      row({ id: "t", to: "taro@x.co", recipientTimeZone: "Asia/Tokyo" }),
      row({ id: "c", to: "cat@x.co", status: "scheduled", scheduledAt: "2026-12-07T13:20:00.000Z" }),
    ];
    const open = (items = WAITING, s = S18) => {
      const t = fakeTransport([{ ok: true, data: s }, { ok: true, data: { added: [] } }, list(items)]);
      render(<CampaignApp />);
      return t;
    };
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
    });
    afterEach(() => vi.useRealTimers());

    it("on an older sender stays visible, disabled, with Update sender", async () => {
      open(WAITING, status({ version: "1.7.0" }));
      await screen.findByRole("button", { name: "Edit: email to ana@x.co" });
      expect(screen.queryByRole("button", { name: /Send selected now/ })).toBeNull();
      expect(screen.queryByRole("checkbox")).toBeNull();
      const group = screen.getByRole("group", { name: "Send now" });
      expect((within(group).getByRole("button", { name: /^Send all \d+ now$/ }) as HTMLButtonElement).disabled).toBe(true);
      expect(group.textContent).toContain("Needs sender 1.8.0.");
      expect(within(group).getByRole("button", { name: "Update sender" })).toBeTruthy();
    });

    it("selected emails: confirms with the timing and the recipients at an odd hour; keeping those scheduled sends the rest", async () => {
      const t = open();
      const user = userEvent.setup();
      const send = await screen.findByRole("button", { name: "Send selected now" });
      expect((send as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByRole("checkbox", { name: "Select the email to sent@x.co" })).toBeNull();
      await user.click(screen.getByRole("checkbox", { name: "Select the email to ana@x.co" }));
      await user.click(screen.getByRole("checkbox", { name: "Select the email to taro@x.co" }));
      await user.click(screen.getByRole("button", { name: "Send 2 now" }));
      const dialog = screen.getByRole("dialog", { name: "Send 2 emails now?" });
      expect(dialog.textContent).toMatch(/First one in about a minute, then one every 5 minutes \(done around \d\d:\d\d\)\./);
      expect(within(dialog).getByRole("list", { name: /outside 08:00–20:00/ }).textContent).toBe("taro@x.co: Mon 22:06 their time (Asia/Tokyo)");
      expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
      t.replies.push({ ok: true, data: { marked: ["a"], overCap: [], notPending: [], items: [] } }, { ok: true, data: S18 }, list(WAITING));
      await user.click(within(dialog).getByRole("button", { name: "Keep these scheduled instead" }));
      expect(await screen.findByText("1 email goes out now.")).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "sendNow")?.body).toMatchObject({ payload: { ids: ["a"] } });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect((screen.getByRole("checkbox", { name: "Select the email to ana@x.co" }) as HTMLInputElement).checked).toBe(false);
    });

    it("Send all now takes every email not sent yet; Cancel and Escape send nothing", async () => {
      const t = open();
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: /^Send all \d+ now$/ }));
      expect(screen.getByRole("dialog", { name: "Send 3 emails now?" })).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await user.click(screen.getByRole("button", { name: /^Send all \d+ now$/ }));
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(t.calls.some((c) => c.body?.action === "sendNow")).toBe(false);
      await user.click(screen.getByRole("button", { name: /^Send all \d+ now$/ }));
      t.replies.push({ ok: true, data: { marked: ["a", "t", "c"], overCap: [], notPending: [], items: [] } }, { ok: true, data: S18 }, list(WAITING));
      await user.click(screen.getByRole("button", { name: "Send 3 now" }));
      expect(await screen.findByText("3 emails go out now, one every 5 minutes.")).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "sendNow")?.body).toMatchObject({ payload: { ids: ["a", "t", "c"] } });
    });

    it("says how many stay scheduled when today's limit is nearly reached", async () => {
      open(WAITING, status({ version: "1.8.0", sentToday: 38, dailyCap: 40 }));
      const user = userEvent.setup();
      await user.click(await screen.findByRole("button", { name: /^Send all \d+ now$/ }));
      const dialog = screen.getByRole("dialog", { name: "Send 2 emails now?" });
      expect(dialog.textContent).toMatch(/Today's sending limit leaves room for 2: 1 other email stays on the normal schedule\./);
    });

    it("can't be used while paused", async () => {
      open(WAITING, status({ version: "1.8.0", paused: true, pauseReason: "user" }));
      const all = await screen.findByRole("button", { name: /^Send all \d+ now$/ });
      expect((all as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText("Resume sending to use Send now.")).toBeTruthy();
    });

    it("while Send now runs: shows each email's place and time left, and sent ones as Sent with their time", async () => {
      const at = NOW.toISOString();
      await fakeBrowser.storage.local.set({ sendNowRun: { ids: ["s1", "s2", "s3"], at } });
      const rows = [
        row({ id: "s1", to: "one@x.co", status: "sent", sentAt: new Date(NOW.getTime() - 2 * 60_000).toISOString() }),
        row({ id: "s2", to: "two@x.co", status: "scheduled", sendNowAt: at, scheduledAt: new Date(NOW.getTime() + 3 * 60_000).toISOString() }),
        row({ id: "s3", to: "three@x.co", status: "queued", sendNowAt: at }),
      ];
      open(rows);
      const line = async (to: string) => (await screen.findByText(to)).closest("tr")!;
      expect(within(await line("two@x.co")).getByText("Sending now · #2 of 3, about 3 min left").className).toBe("chip blue");
      expect(within(await line("three@x.co")).getByText("Sending now · #3 of 3, about 8 min left")).toBeTruthy();
      const sent = await line("one@x.co");
      expect(within(sent).getByText("Sent").className).toBe("chip green");
      expect(within(sent).getByText(/\d\d:\d\d/)).toBeTruthy();
    });

    it("still reloads the emails when the sender is too busy to report its status", async () => {
      const sentAt = new Date(NOW.getTime() - 60_000).toISOString();
      // The sender is mid-send: getStatus answers busy twice (one retry), then the list is read on its own.
      const t = fakeTransport([{ ok: false, error: "busy" }, { ok: false, error: "busy" }, list([row({ id: "s9", to: "nine@x.co", status: "sent", sentAt })])]);
      render(<CampaignApp />);
      const r = (await screen.findByText("nine@x.co")).closest("tr")!;
      expect(within(r).getByText("Sent")).toBeTruthy();
      expect(t.calls.map((c) => c.body?.action)).toEqual(["getStatus", "getStatus", "listQueue"]);
    });

    it("shows Sending now with Undo, which puts the email back on its schedule", async () => {
      const marked = [WAITING[0]!, row({ id: "a", to: "ana@x.co", sendNowAt: NOW.toISOString() })];
      const t = open(marked);
      const user = userEvent.setup();
      expect(await screen.findByText("Sending now · #1 of 1, about 1 min left")).toBeTruthy();
      t.replies.push({ ok: true, data: { undone: ["a"], notPending: [], items: [] } }, { ok: true, data: S18 }, list([WAITING[0]!, WAITING[1]!]));
      await user.click(screen.getByRole("button", { name: "Undo Send now: email to ana@x.co" }));
      expect(await screen.findByText("The email to ana@x.co is back on its normal schedule.")).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "undoSendNow")?.body).toMatchObject({ payload: { ids: ["a"] } });
    });
  });

  describe("delete (sender 1.6.0)", () => {
    const S16 = status({ version: "1.6.0" });
    const contact = (email: string, row: number) => ({ email, emailRaw: email, warnings: [], info: [], row });
    const deleted = {
      cancelled: 1,
      removedRows: 3,
      removedLogLines: 5,
      keptLogLines: 2,
      suppressed: 1,
      forgotten: 0,
      checked: ["sent@x.co", "queued@x.co", "failed@x.co"],
      contacts: [{ email: "sent@x.co", prior: "sent", at: "2026-12-07T02:00:00.000Z" }],
    };

    it("asks first; Keep it and Escape do nothing", async () => {
      const t = fakeTransport([{ ok: true, data: S16 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      const [del] = await screen.findAllByRole("button", { name: "Delete campaign" });
      await user.click(del!);
      const dialog = screen.getByRole("dialog", { name: "Delete this campaign? This can't be undone." });
      expect(dialog.textContent).toMatch(/The email not sent yet is cancelled first/);
      expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Keep it" }));
      await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      await user.click(del!);
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(t.calls.some((c) => c.body?.action === "deleteCampaign")).toBe(false);
    });

    it("deletes in the Sheet and here, keeping emailed contacts marked as contacted", async () => {
      const l = await saveNewList({ name: "A", fileName: "a.csv", contacts: [contact("sent@x.co", 2), contact("queued@x.co", 3)], rejected: 0 });
      await saveBatch({ id: "c1", campaignId: "c1", createdAt: "", updatedAt: "", queuedAt: "2026-12-07T00:00:00.000Z", drafts: [] });
      const t = fakeTransport([{ ok: true, data: S16 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      const [del] = await screen.findAllByRole("button", { name: "Delete campaign" });
      await user.click(del!);
      const dialog = screen.getByRole("dialog");
      const forget = within(dialog).getByRole("checkbox", { name: /Also forget these contacts/ }) as HTMLInputElement;
      expect(forget.checked).toBe(false);
      t.replies.push({ ok: true, data: deleted }, { ok: true, data: S16 }, list([ITEMS[3]!]));
      await user.click(within(dialog).getByRole("button", { name: "Delete campaign" }));
      expect(await screen.findByText(/Campaign deleted\. 1 email not sent yet was cancelled\. 1 emailed address is remembered/)).toBeTruthy();
      expect(screen.getByText(/SendLog keeps this campaign.s send records/)).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "deleteCampaign")?.body?.payload).toEqual({ campaignId: "c1" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(await loadBatch("c1")).toBeNull();
      const stored = await loadContacts(l.id);
      expect(stored.map((c) => [c.email, c.sheet?.prior ?? null, c.selected])).toEqual([
        ["sent@x.co", "sent", false],
        ["queued@x.co", null, true],
      ]);
    });

    it("forgets the contacts only when ticked, after a warning", async () => {
      const t = fakeTransport([{ ok: true, data: S16 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await user.click((await screen.findAllByRole("button", { name: "Delete campaign" }))[0]!);
      const dialog = screen.getByRole("dialog");
      await user.click(within(dialog).getByRole("checkbox", { name: /Also forget these contacts/ }));
      expect(within(dialog).getByRole("note").textContent).toMatch(/Opt-outs and bounces stay on your do-not-contact list/);
      t.replies.push({ ok: true, data: { ...deleted, suppressed: 0, forgotten: 1, contacts: [] } }, { ok: true, data: S16 }, list([ITEMS[3]!]));
      await user.click(within(dialog).getByRole("button", { name: "Delete campaign" }));
      expect(await screen.findByText(/1 emailed address was forgotten: you can email it again/)).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "deleteCampaign")?.body?.payload).toEqual({ campaignId: "c1", forgetContacts: true });
    });

    it("offers no forgetting when nothing went out; an older sender gets no Delete", async () => {
      fakeTransport([{ ok: true, data: S16 }, { ok: true, data: { added: [] } }, list([ITEMS[3]!])]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await user.click(await screen.findByRole("button", { name: "Delete campaign" }));
      expect(within(screen.getByRole("dialog")).queryByRole("checkbox")).toBeNull();
      cleanup();
      fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
      render(<CampaignApp />);
      const update = await screen.findByRole("note", { name: "Sender update" });
      expect(update.textContent).toContain("A sender update is ready. It adds deleting campaigns, your own opt-out line and Not now, Send now, a daily range up to 70 emails, waiting out Google's daily limit instead of pausing, sending yourself a test of any email in Review, sending without the opt-out line, saving an edited email without its opt-out line, warm weekend notes, one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings.");
      expect(within(update).getByRole("button", { name: "Update sender" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Delete campaign" })).toBeNull();
    });
  });

  it("asks to update an older sender, and doesn't call the new actions", async () => {
    const t = fakeTransport([{ ok: true, data: status({ version: "1.3.0" }) }]);
    render(<CampaignApp />);
    expect(await screen.findByText("Seeing campaigns here: needs the latest sender.")).toBeTruthy();
    expect(screen.getByRole("note", { name: "Sender update" }).textContent).toMatch(/^A sender update is ready\. It adds campaigns, outcomes and pause alerts, /);
    expect(screen.getByRole("button", { name: "Pause sending" })).toBeTruthy();
    expect(t.calls.map((c) => c.body?.action)).toEqual(["getStatus"]);
  });

  it("names recipients and companies from this browser's batch", async () => {
    await browser.storage.local.set({
      "draftBatch:c1": {
        id: "c1",
        campaignId: "c1",
        createdAt: "2026-12-07T00:00:00.000Z",
        updatedAt: "2026-12-07T00:00:00.000Z",
        drafts: [{ id: "q", listId: "l", contactId: "k", email: "queued@x.co", fields: { firstName: "Ann", lastName: "Lee" }, company: { key: "acme", name: "Acme", domain: "acme.com" }, mode: "template", state: "queued", subject: "Hello", text: "Hi", edited: false }],
      },
    });
    fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(ITEMS)]);
    render(<CampaignApp />);
    const cell = (await screen.findByText("queued@x.co")).closest("tr")!;
    expect(within(cell).getByText("Ann Lee")).toBeTruthy();
    expect(within(cell).getByText("Acme")).toBeTruthy();
  });

  describe("edit, retry and uncertain (M7 §5–§6)", () => {
    const BODY = `Hi Ann,\n\nI follow Acme.\n\nBest regards,\n\nJane Doe\n\n${OPT_OUT_LINE}`;

    it("edits a queued email: loads its body, blocks a missing opt-out line, saves and updates the local copy", async () => {
      await savePreferences({
        yourName: "Jane Doe",
        targetRoles: ["Backend Engineer"],
        seniority: "senior",
        opportunityType: "speculative",
        locations: ["Berlin"],
        openToRelocation: false,
        remote: "hybrid",
        availability: { kind: "now" },
        signature: "Jane Doe",
        optOutLine: "If the timing isn't right, just let me know and I'll hold off for now.",
      });
      await browser.storage.local.set({
        "draftBatch:c1": {
          id: "c1", campaignId: "c1", createdAt: "2026-12-07T00:00:00.000Z", updatedAt: "2026-12-07T00:00:00.000Z",
          drafts: [{ id: "q", listId: "l", contactId: "k", email: "queued@x.co", fields: { firstName: "Ann" }, company: { key: "acme", name: "Acme", domain: null }, mode: "template", state: "queued", subject: "Hello", text: "Hi Ann,\n\nI follow Acme.\n\nBest regards,", edited: false }],
        },
      });
      const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(ITEMS), { ok: true, data: { ...ITEMS[1], body: BODY } }]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await user.click(await screen.findByRole("button", { name: "Edit: email to queued@x.co" }));
      const box = (await screen.findByLabelText(/Email \(with your signature/)) as HTMLTextAreaElement;
      expect(box.value).toBe(BODY);
      await user.clear(box);
      await user.type(box, "Hi Ann,{enter}{enter}Short note.");
      // Since sender 1.13.0 a missing line is a warning, never a block.
      expect(screen.getByText(/No opt-out line: this email will be sent without one/).className).toBe("warning");
      expect((screen.getByRole("button", { name: "Save and approve" }) as HTMLButtonElement).disabled).toBe(false);
      const edited = `Hi Ann,\n\nI follow Acme closely.\n\nBest regards,\n\nJane Doe\n\n${OPT_OUT_LINE}`;
      await user.clear(box);
      await user.click(box);
      await user.paste(edited);
      const subject = screen.getByLabelText("Subject");
      await user.clear(subject);
      await user.type(subject, "New subject");
      t.replies.push({ ok: true, data: { ...ITEMS[1], subject: "New subject" } }, { ok: true, data: S14 }, list(ITEMS));
      await user.click(screen.getByRole("button", { name: "Save and approve" }));
      expect(await screen.findByText(/replaces the approved one/)).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "editQueued")?.body).toMatchObject({ payload: { id: "q", subject: "New subject", body: edited } });
      const draft = (await loadBatch("c1"))!.drafts[0]!;
      expect(draft).toMatchObject({ subject: "New subject", text: "Hi Ann,\n\nI follow Acme closely.\n\nBest regards,", edited: true });
    });

    it("saves an edit without the opt-out line after a confirm, exactly as written (sender 1.13.0)", async () => {
      const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(ITEMS), { ok: true, data: { ...ITEMS[1], body: BODY } }]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await user.click(await screen.findByRole("button", { name: "Edit: email to queued@x.co" }));
      const box = (await screen.findByLabelText(/Email \(with your signature/)) as HTMLTextAreaElement;
      const edited = "Hi Ann,\n\nShort note.\n\nJane";
      await user.clear(box);
      await user.click(box);
      await user.paste(edited);
      await user.click(screen.getByRole("button", { name: "Save and approve" }));
      const dialog = await screen.findByRole("dialog", { name: "Send the email to queued@x.co without an opt-out line?" });
      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(t.calls.some((c) => c.body?.action === "editQueued")).toBe(false);
      expect(box.value).toBe(edited);
      t.replies.push({ ok: true, data: { ...ITEMS[1] } }, { ok: true, data: S14 }, list(ITEMS));
      await user.click(screen.getByRole("button", { name: "Save and approve" }));
      await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save without it" }));
      expect(await screen.findByText(/replaces the approved one/)).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "editQueued")?.body).toMatchObject({ payload: { id: "q", subject: "Hello", body: edited, optOutLine: "-" } });
    });

    it("retries a failed email that ran out of attempts, never an invalid recipient", async () => {
      const items = [row({ id: "t", to: "temp@x.co", status: "failed", statusReason: "temporary errors: retries exhausted" }), ITEMS[2]!];
      const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(items)]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      expect(screen.queryByRole("button", { name: "Retry: email to failed@x.co" })).toBeNull();
      t.replies.push({ ok: true, data: row({ id: "t", status: "queued" }) }, { ok: true, data: S14 }, list(items));
      await user.click(await screen.findByRole("button", { name: "Retry: email to temp@x.co" }));
      expect(await screen.findByText(/Gmail Sent is checked first, so it can't go out twice/)).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "retryFailed")?.body).toMatchObject({ payload: { id: "t" } });
    });

    it("checks an uncertain email in Gmail Sent, then marks it sent; not sent needs a confirmation", async () => {
      const items = [row({ id: "u", to: "unsure@x.co", status: "uncertain", statusReason: "unknown send error" })];
      const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(items)]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await user.click(await screen.findByRole("button", { name: "Check: email to unsure@x.co" }));
      t.replies.push({ ok: true, data: { found: false } });
      await user.click(screen.getByRole("button", { name: "Check Gmail Sent again" }));
      expect(await screen.findByText(/Not found in Gmail Sent/)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Mark not sent" }));
      await user.click(within(screen.getByRole("dialog", { name: "Mark the email to unsure@x.co as not sent?" })).getByRole("button", { name: "Cancel" }));
      expect(t.calls.some((c) => c.body?.action === "resolveUncertain")).toBe(false);
      t.replies.push({ ok: true, data: { found: true } });
      await user.click(screen.getByRole("button", { name: "Check Gmail Sent again" }));
      expect(await screen.findByText("Found in Gmail Sent: it went out.")).toBeTruthy();
      expect((screen.getByRole("button", { name: "Mark not sent" }) as HTMLButtonElement).disabled).toBe(true);
      t.replies.push({ ok: true, data: row({ id: "u", status: "sent" }) }, { ok: true, data: S14 }, list([row({ id: "u", to: "unsure@x.co", status: "sent" })]));
      await user.click(screen.getByRole("button", { name: "Mark sent" }));
      expect(await screen.findByText(/Marked as sent/)).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "resolveUncertain")?.body).toMatchObject({ payload: { id: "u", as: "sent" } });
    });
  });

  describe("outcomes and results (M7 §7–§8)", () => {
    const SENT = [
      row({ id: "a", to: "ann@acme.co", status: "sent", sentAt: "2026-12-07T02:00:00.000Z" }),
      row({ id: "b", to: "bob@acme.co", status: "sent", sentAt: "2026-12-07T02:10:00.000Z" }),
      row({ id: "c", to: "cat@acme.co" }),
    ];

    it("shows outcomes as tags and results per campaign and in total", async () => {
      fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(SENT, [{ to: "ann@acme.co", outcomes: ["replied", "positive"], at: "" }])]);
      render(<CampaignApp />);
      const annRow = (await screen.findByText("ann@acme.co")).closest("tr")!;
      expect(within(annRow).getByText("Replied")).toBeTruthy();
      expect(within(annRow).getByText("Positive")).toBeTruthy();
      expect(screen.getByText("Positive 1 (50%)")).toBeTruthy();
      const total = screen.getByRole("table", { name: "Results: All campaigns" });
      expect(within(total).getAllByRole("cell").map((c) => c.textContent)).toEqual(["2", "1 (50%)", "1 (50%)", "0 (0%)", "0 (0%)", "0 (0%)", "0 (0%)"]);
      expect(screen.getByText(/Striker doesn't read your inbox/)).toBeTruthy();
    });

    it("shows status as a coloured chip, the reason under it, numbers right-aligned (design system)", async () => {
      const items = [
        row({ id: "s", to: "sent@x.co", status: "sent", sentAt: "2026-12-07T02:00:00.000Z" }),
        row({ id: "f", to: "fail@x.co", status: "failed", statusReason: "skipped: not in dev allowlist" }),
      ];
      fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(items)]);
      render(<CampaignApp />);
      const sentRow = (await screen.findByText("sent@x.co")).closest("tr")!;
      expect(within(sentRow).getByText("Sent").className).toBe("chip green");
      const failRow = screen.getByText("fail@x.co").closest("tr")!;
      expect(within(failRow).getByText("Failed").className).toBe("chip red");
      expect(within(failRow).getByText("Not one of your test addresses (test mode is on)").className).toBe("cell-sub");
      const headers = within(screen.getByRole("table", { name: "Results: All campaigns" })).getAllByRole("columnheader");
      expect(headers.every((h) => h.className === "num")).toBe(true);
    });

    it("an empty Campaigns page offers to start one", async () => {
      fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list([])]);
      render(<CampaignApp />);
      expect(await screen.findByRole("heading", { name: "No campaigns yet." })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Start a campaign" }).getAttribute("href")).toBe("#/campaigns/current/recipients");
    });

    it("puts a third action in the ⋯ menu", async () => {
      fakeTransport([{ ok: true, data: status({ version: "1.8.0" }) }, { ok: true, data: { added: [] } }, list([row({ id: "n", to: "now@x.co", status: "queued", sendNowAt: "2026-12-07T09:00:00.000Z" })])]);
      render(<CampaignApp />);
      const r = (await screen.findByText("now@x.co")).closest("tr")!;
      expect(within(r).getByText(/^Sending now · #1 of 1, about \d+ min left$/).className).toBe("chip blue");
      const menu = within(r).getByLabelText("More actions: email to now@x.co").closest("details")!;
      expect(within(menu).getByRole("button", { name: "Edit: email to now@x.co" })).toBeTruthy();
      expect(within(menu).getByRole("button", { name: "Remove: email to now@x.co" })).toBeTruthy();
      expect(within(r).getByRole("button", { name: "Undo Send now: email to now@x.co" }).closest("details")).toBeNull();
    });

    it("the ⋯ menu closes on a click outside, on Escape, when another opens, and after an action", async () => {
      const rows = [row({ id: "n", to: "now@x.co", status: "queued", sendNowAt: "2026-12-07T09:00:00.000Z" }), row({ id: "m", to: "more@x.co", status: "queued", sendNowAt: "2026-12-07T09:00:00.000Z" })];
      fakeTransport([{ ok: true, data: status({ version: "1.8.0" }) }, { ok: true, data: { added: [] } }, list(rows), { ok: true, data: { ...rows[1], body: "Hi,\n\nText." } }]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await screen.findByText("now@x.co");
      const summary = (to: string) => screen.getByLabelText(`More actions: email to ${to}`);
      const isOpen = (to: string) => (summary(to).closest("details") as HTMLDetailsElement).open;

      await user.click(summary("now@x.co"));
      expect(isOpen("now@x.co")).toBe(true);
      await user.click(screen.getByRole("heading", { level: 1 }));
      expect(isOpen("now@x.co")).toBe(false);

      await user.click(summary("now@x.co"));
      await user.keyboard("{Escape}");
      expect(isOpen("now@x.co")).toBe(false);
      expect(document.activeElement).toBe(summary("now@x.co"));

      await user.click(summary("now@x.co"));
      await user.click(summary("more@x.co"));
      expect(isOpen("now@x.co")).toBe(false);
      expect(isOpen("more@x.co")).toBe(true);

      await user.click(screen.getByRole("button", { name: "Edit: email to more@x.co" }));
      expect(document.querySelectorAll("details.menu[open]")).toHaveLength(0);
      expect(await screen.findByRole("group", { name: "Edit the email to more@x.co" })).toBeTruthy();
    });

    it("shows Not now with the date they can be contacted again (sender 1.7.0)", async () => {
      await browser.storage.local.set({ notNowCooldownDays: 30 });
      const at = "2026-12-07T09:00:00.000Z";
      fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(SENT, [{ to: "ann@acme.co", outcomes: ["replied", "not_now"], at, notNowAt: at }])]);
      render(<CampaignApp />);
      const annRow = (await screen.findByText("ann@acme.co")).closest("tr")!;
      expect(within(annRow).getByText("Not now — can contact again on 6 Jan 2027")).toBeTruthy();
      expect(within(annRow).getByText("Replied")).toBeTruthy();
    });

    it("marks an interview, and opts out after confirming, with the domain only when ticked", async () => {
      const t = fakeTransport([{ ok: true, data: S14 }, { ok: true, data: { added: [] } }, list(SENT)]);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await user.click(await screen.findByRole("button", { name: "Outcomes: email to ann@acme.co" }));
      const panel = screen.getByRole("group", { name: "Outcomes for ann@acme.co" });
      t.replies.push(
        { ok: true, data: { outcomes: { to: "ann@acme.co", outcomes: ["replied", "positive", "interview"], at: "" }, excluded: [], skipped: 0 } },
        { ok: true, data: S14 },
        list(SENT, [{ to: "ann@acme.co", outcomes: ["replied", "positive", "interview"], at: "" }]),
      );
      await user.click(within(panel).getByLabelText("Interview"));
      expect(await screen.findByText("Marked Interview for ann@acme.co.")).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "recordOutcome")?.body).toMatchObject({ payload: { to: "ann@acme.co", outcome: "interview", action: "add", campaignId: "c1" } });
      expect((within(screen.getByRole("group", { name: "Outcomes for ann@acme.co" })).getByLabelText("Replied") as HTMLInputElement).checked).toBe(true);

      await user.click(within(screen.getByRole("group", { name: "Outcomes for ann@acme.co" })).getByLabelText("Opted out"));
      const dialog = screen.getByRole("alertdialog", { name: "Confirm opt-out" });
      expect(within(dialog).getByText(/skips any email still waiting for them, in every campaign/)).toBeTruthy();
      const domainBox = within(dialog).getByLabelText("Also block everyone at @acme.co") as HTMLInputElement;
      expect(domainBox.checked).toBe(false);
      await user.click(domainBox);
      t.replies.push(
        { ok: true, data: { outcomes: { to: "ann@acme.co", outcomes: ["replied", "positive", "interview", "opted_out"], at: "" }, excluded: ["ann@acme.co", "@acme.co"], skipped: 1 } },
        { ok: true, data: S14 },
        list(SENT),
      );
      await user.click(within(dialog).getByRole("button", { name: "Confirm opt-out" }));
      expect(await screen.findByText(/Added to your do-not-contact list: ann@acme.co, @acme.co. 1 waiting email was skipped./)).toBeTruthy();
      expect(t.calls.filter((c) => c.body?.action === "recordOutcome").at(-1)?.body).toMatchObject({ payload: { outcome: "opted_out", action: "add", blockDomain: true } });
    });
  });
});
