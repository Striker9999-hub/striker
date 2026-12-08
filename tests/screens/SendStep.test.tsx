// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import type { QueueItemView } from "@/shared/types";
import { appUrl } from "@/utils/appNav";
import { connectSender } from "@/utils/connection";
import { approveMany, loadBatch, newBatch, saveBatch, setCurrentBatch, setUseTemplateMany, switchToTemplate } from "@/utils/draftStore";
import { included, loadCampaignData } from "@/screens/campaign/campaignData";
import { SendStep } from "@/screens/campaign/SendStep";
import { CODE, fakeTransport, status } from "../utils/fakeSender";
import { seedDrafting } from "../helpers/draftFixtures";
import { row } from "../helpers/queueRows";

beforeEach(async () => {
  fakeBrowser.reset();
  fakeTransport([]);
  await connectSender({ code: CODE });
});
afterEach(cleanup);

async function seedApproved(n: number) {
  await seedDrafting({ key: false });
  await setUseTemplateMany(["new.example"], true);
  const d = await loadCampaignData();
  const made = newBatch(included(d), d.template);
  const b = { ...made, drafts: made.drafts.map((x) => (x.mode === "ai" ? switchToTemplate(x, d.template) : x)) };
  await saveBatch(b);
  await setCurrentBatch(b.id);
  await approveMany(
    b.id,
    b.drafts.slice(0, n).map((x) => x.id),
  );
  return b;
}

describe("Send & track step (M9 U5)", () => {
  it("asks to approve first when nothing is approved", async () => {
    await seedApproved(0);
    fakeTransport([{ ok: true, data: status() }]);
    render(<SendStep id="current" />);
    expect(await screen.findByText("No approved emails yet.")).toBeTruthy();
  });

  it("one confirmation queues only the approved emails, then opens the campaign", async () => {
    const b = await seedApproved(2);
    const t = fakeTransport([{ ok: true, data: status() }]);
    const user = userEvent.setup();
    render(<SendStep id="current" />);
    expect(await screen.findByText("1 email not approved (skipped, not drafted or not reviewed) stay out of this campaign.")).toBeTruthy();
    t.replies.push({ ok: true, data: { added: 2, duplicates: [], rejected: [] } });
    await user.click(await screen.findByRole("button", { name: "Send 2 approved emails →" }));
    await screen.findByRole("button", { name: "Send 2 approved emails →" });
    const sent = t.calls.find((c) => c.body?.action === "addToQueue")!.body as { payload: { items: { to: string }[] } };
    expect(sent.payload.items.map((i) => i.to)).toEqual([b.drafts[0]!.email, b.drafts[1]!.email]);
    expect((await loadBatch(b.id))!.drafts.map((d) => d.state)).toEqual(["queued", "queued", "drafted"]);
    expect((await browser.tabs.query({})).map((x) => x.url).at(-1)).toBe(appUrl(`/campaigns/${b.campaignId}/send`));

    // The campaign's own page: the queue result once, summary cards, filters.
    cleanup();
    const items: QueueItemView[] = [
      row({ id: b.drafts[0]!.id, campaignId: b.campaignId, to: b.drafts[0]!.email, status: "sent", sentAt: "2026-12-07T02:00:00.000Z" }),
      row({ id: b.drafts[1]!.id, campaignId: b.campaignId, to: b.drafts[1]!.email, status: "uncertain" }),
      row({ id: "other", campaignId: "older", to: "z@x.co", approvedAt: "2026-12-01T01:00:00.000Z" }),
    ];
    fakeTransport([{ ok: true, data: status({ version: "1.4.0" }) }, { ok: true, data: { added: [] } }, { ok: true, data: { items, outcomes: [] } }]);
    render(<SendStep id={b.campaignId} />);
    expect((await screen.findAllByRole("status")).some((s) => s.textContent?.startsWith("Queued 2 emails in your Sheet."))).toBe(true);
    const cards = await screen.findByLabelText("Campaign summary");
    expect(cards.textContent).toContain("Sent 1 of 2");
    expect(cards.textContent).toContain("To check1");
    expect(screen.queryByText("z@x.co")).toBeNull();
    const user2 = userEvent.setup();
    await user2.click(within(screen.getByRole("group", { name: "Show" })).getByRole("button", { name: "To check" }));
    expect(screen.queryByText(b.drafts[0]!.email)).toBeNull();
    expect(screen.getByText(b.drafts[1]!.email)).toBeTruthy();
  }, 15_000);
});
