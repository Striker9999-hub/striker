// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { CampaignsScreen, campaignState } from "@/screens/CampaignsScreen";
import { connectSender } from "@/utils/connection";
import { CODE, fakeTransport, status } from "../utils/fakeSender";
import { row } from "../helpers/queueRows";
import { seedDrafting } from "../helpers/draftFixtures";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

describe("Campaigns page (UI polish §3)", () => {
  it("empty: says so and offers Start a campaign", async () => {
    render(<CampaignsScreen />);
    expect(await screen.findByText("No campaigns yet")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Start a campaign" }).getAttribute("href")).toBe("#/campaigns/current/recipients");
  });

  it("shows the campaign in preparation with its steps and Continue, and every campaign with status, progress and replies", async () => {
    await seedDrafting();
    const { saveBatch, setCurrentBatch, newBatch } = await import("@/utils/draftStore");
    const b = await saveBatch(newBatch([], null));
    await setCurrentBatch(b.id);
    await connectSender({ code: CODE });
    fakeTransport([
      { ok: true, data: status({ version: "1.11.0" }) },
      {
        ok: true,
        data: {
          items: [
            row({ id: "a", to: "a@acme.io", status: "sent" }),
            row({ id: "b", to: "b@beta.io", status: "queued" }),
            row({ id: "o", campaignId: "old", to: "o@x.co", status: "sent", approvedAt: "2026-12-01T01:00:00.000Z" }),
          ],
          outcomes: [{ to: "a@acme.io", outcomes: ["replied"] }],
        },
      },
    ]);
    render(<CampaignsScreen />);
    const prep = await screen.findByRole("region", { name: "In preparation" });
    expect(within(prep).getByRole("list", { name: "Campaign steps" }).textContent).toContain("Recipients");
    expect(within(prep).getByRole("link", { name: "Continue →" })).toBeTruthy();
    // One primary button: Continue. New campaign isn't offered while one is in preparation.
    expect(screen.queryByRole("link", { name: "New campaign" })).toBeNull();
    const list = within(await screen.findByRole("list", { name: "All campaigns" }));
    const rows = list.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Sending");
    expect(rows[0]!.textContent).toContain("1 / 2 sent");
    expect(rows[0]!.textContent).toContain("1 reply");
    expect(rows[1]!.textContent).toContain("Done");
    expect(within(rows[1]!).getByRole("link").getAttribute("href")).toBe("#/campaigns/old/send");
  });

  it("names each campaign's state", () => {
    const c = (counts: Record<string, number>) => ({ counts, items: [] });
    expect(campaignState(c({ queued: 2, sent: 1 }), false)).toEqual(["blue", "Sending"]);
    expect(campaignState(c({ queued: 2 }), true)).toEqual(["yellow", "Paused"]);
    expect(campaignState(c({ sent: 3 }), false)).toEqual(["green", "Done"]);
    expect(campaignState(c({ cancelled: 3 }), false)).toEqual(["gray", "Cancelled"]);
  });
});
