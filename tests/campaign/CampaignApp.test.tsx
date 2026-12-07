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
    const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const user = userEvent.setup();
    render(<CampaignApp />);
    const cancel = await screen.findByRole("button", { name: "Cancel campaign" });
    await user.click(cancel);
    expect(ask).toHaveBeenLastCalledWith("Skip the email not sent yet? Sent emails stay sent.");
    expect(t.calls.some((c) => c.body?.action === "cancel")).toBe(false);
    t.replies.push({ ok: true, data: { cancelled: 1 } }, { ok: true, data: S14 }, list(ITEMS));
    await user.click(cancel);
    expect(await screen.findByText(/Campaign cancelled: 1 email skipped/)).toBeTruthy();
    expect(t.calls.find((c) => c.body?.action === "cancel")?.body).toMatchObject({ payload: { campaignId: "c1" } });
    ask.mockRestore();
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
      expect(screen.getByText(/SendLog keeps 2 send records/)).toBeTruthy();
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
      expect(within(dialog).getByRole("note").textContent).toMatch(/Opt-outs and bounces are never forgotten/);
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
      expect(await screen.findByText("Update your sender to 1.6.0 to delete campaigns.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Delete campaign" })).toBeNull();
    });
  });

  it("asks to update an older sender, and doesn't call the new actions", async () => {
    const t = fakeTransport([{ ok: true, data: status({ version: "1.3.0" }) }]);
    render(<CampaignApp />);
    expect(await screen.findByText(/Update your sender to 1.4.0/)).toBeTruthy();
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
      expect(screen.getByText("The opt-out line is missing.")).toBeTruthy();
      expect((screen.getByRole("button", { name: "Save and approve" }) as HTMLButtonElement).disabled).toBe(true);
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
      const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
      const user = userEvent.setup();
      render(<CampaignApp />);
      await user.click(await screen.findByRole("button", { name: "Check: email to unsure@x.co" }));
      t.replies.push({ ok: true, data: { found: false } });
      await user.click(screen.getByRole("button", { name: "Check Gmail Sent again" }));
      expect(await screen.findByText(/Not found in Gmail Sent/)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Mark not sent" }));
      expect(ask).toHaveBeenCalled();
      expect(t.calls.some((c) => c.body?.action === "resolveUncertain")).toBe(false);
      t.replies.push({ ok: true, data: { found: true } });
      await user.click(screen.getByRole("button", { name: "Check Gmail Sent again" }));
      expect(await screen.findByText("Found in Gmail Sent: it went out.")).toBeTruthy();
      expect((screen.getByRole("button", { name: "Mark not sent" }) as HTMLButtonElement).disabled).toBe(true);
      t.replies.push({ ok: true, data: row({ id: "u", status: "sent" }) }, { ok: true, data: S14 }, list([row({ id: "u", to: "unsure@x.co", status: "sent" })]));
      await user.click(screen.getByRole("button", { name: "Mark sent" }));
      expect(await screen.findByText(/Marked as sent/)).toBeTruthy();
      expect(t.calls.find((c) => c.body?.action === "resolveUncertain")?.body).toMatchObject({ payload: { id: "u", as: "sent" } });
      ask.mockRestore();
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
      expect(screen.getByText("Replies 1 (50%) · Positive 1 (50%) · Interviews 0 (0%) · Not now 0 (0%) · Opt-outs 0 (0%) · Bounces 0 (0%)")).toBeTruthy();
      const total = screen.getByRole("table", { name: "Results: All campaigns" });
      expect(within(total).getAllByRole("cell").map((c) => c.textContent)).toEqual(["2", "1 (50%)", "1 (50%)", "0 (0%)", "0 (0%)", "0 (0%)", "0 (0%)"]);
      expect(screen.getByText(/Striker doesn't read your inbox/)).toBeTruthy();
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
