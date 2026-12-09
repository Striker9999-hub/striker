// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { HomeScreen } from "@/screens/HomeScreen";
import { connectSender } from "@/utils/connection";
import { loadSetupProgress, markSetupComplete } from "@/utils/setup";
import { finishSetupHiddenItem, testEmailConfirmedItem } from "@/utils/finishSetup";
import userEvent from "@testing-library/user-event";
import { CODE, fakeTransport, status } from "../utils/fakeSender";
import { row } from "../helpers/queueRows";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

describe("Home (M9 §3)", () => {
  it("shows the setup card until setup is done", async () => {
    render(<HomeScreen />);
    expect(await screen.findByRole("button", { name: "Start setup" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Setup" }).textContent).toContain("0 of 3 steps done.");
    expect(screen.queryByLabelText("Numbers")).toBeNull();
  });

  it("next step, sending, numbers and campaigns with progress", async () => {
    await connectSender({ code: CODE });
    await markSetupComplete(await loadSetupProgress());
    fakeTransport([
      { ok: true, data: status({ version: "1.4.0", sentToday: 3, dailyCap: 20 }) },
      {
        ok: true,
        data: {
          items: [
            row({ id: "a", to: "a@x.co", status: "sent" }),
            row({ id: "b", to: "b@x.co", status: "sent" }),
            row({ id: "c", to: "c@x.co", status: "queued" }),
            row({ id: "o", campaignId: "old", to: "o@x.co", status: "sent", approvedAt: "2026-12-01T01:00:00.000Z" }),
          ],
          outcomes: [{ to: "a@x.co", outcomes: ["replied"] }],
        },
      },
    ]);
    render(<HomeScreen />);
    expect(await screen.findByRole("button", { name: "Start a campaign" })).toBeTruthy();
    expect((await screen.findByText(/Sent today: 3 of 20/)).textContent).toContain("Change");
    const numbers = screen.getByLabelText("Numbers");
    await within(numbers).findByText("3");
    expect(numbers.textContent).toContain("Sent (all time)3");
    expect(numbers.textContent).toContain("Replies1 of 3 (33%)");
    expect(within(numbers).getByRole("link", { name: /Sent \(all time\)/ }).getAttribute("href")).toBe("#/sent");
    expect(within(numbers).getByRole("link", { name: /Replies/ }).getAttribute("href")).toBe("#/replies");
    expect(within(numbers).getByRole("button", { name: "About Replies" })).toBeTruthy();
    const list = within(screen.getByRole("list", { name: "Campaigns" }));
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    expect(list.getAllByRole("listitem")[0]!.textContent).toContain("2 of 3 sent");
    expect(list.getAllByRole("listitem")[0]!.textContent).toContain("1 reply");
    expect(list.getAllByRole("listitem")[1]!.textContent).toContain("Done");
    expect(screen.getByRole("link", { name: "New campaign" }).getAttribute("href")).toBe("#/campaigns/current/recipients");
  });

  it("lists what the wizard left for later until it's done or hidden", async () => {
    const user = userEvent.setup();
    await connectSender({ code: CODE });
    await markSetupComplete(await loadSetupProgress());
    await testEmailConfirmedItem.setValue(true);
    fakeTransport([{ ok: true, data: status() }, { ok: true, data: { items: [], outcomes: [] } }]);
    render(<HomeScreen />);
    const card = await screen.findByRole("region", { name: "Finish setup" });
    expect(card.textContent).toContain("Your name and signature");
    expect(card.textContent).toContain("Send yourself a test email (done)");
    expect(within(card).getByRole("link", { name: "Finish setup" }).getAttribute("href")).toBe("#/finish");
    await user.click(within(card).getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("region", { name: "Finish setup" })).toBeNull();
    expect(await finishSetupHiddenItem.getValue()).toBe(true);
  });
});
