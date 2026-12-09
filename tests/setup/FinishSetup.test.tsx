// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { FinishSetupScreen } from "@/entrypoints/setup/FinishSetup";
import { connectSender, loadSender } from "@/utils/connection";
import { loadFinishChecklist, testEmailConfirmedItem } from "@/utils/finishSetup";
import { loadPreferences } from "@/utils/profileStore";
import { saveGeminiKey } from "@/utils/settings";
import { CODE, fakeTransport, status } from "../utils/fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

const click = async (user: ReturnType<typeof userEvent.setup>, name: string | RegExp) =>
  user.click(await screen.findByRole("button", { name }));

describe("Finish setup (AI key, signature, test email)", () => {
  it("the checklist follows what's done", async () => {
    expect(await loadFinishChecklist(null)).toEqual({ ai: false, you: false, test: false });
    await saveGeminiKey("AIzaSyA-test-key-1234567890abcdefghijk");
    await testEmailConfirmedItem.setValue(true);
    expect(await loadFinishChecklist(null)).toEqual({ ai: true, you: false, test: true });
    await testEmailConfirmedItem.setValue(false);
    expect((await loadFinishChecklist({ lastTestEmailAt: "2026-12-01T10:00:00.000Z" })).test).toBe(true);
  });

  it("saves name and signature, and validates them", async () => {
    const user = userEvent.setup();
    render(<FinishSetupScreen />);
    await click(user, "Save");
    expect(await screen.findByText(/Enter your name as recipients should see it/)).toBeTruthy();
    await user.type(await screen.findByLabelText("Your name"), "SAM LEE");
    await user.type(screen.getByLabelText("Signature"), "Sam Lee");
    await click(user, "Save");
    await screen.findByText("Saved.");
    expect(await loadPreferences()).toMatchObject({ yourName: "Sam Lee", signature: "Sam Lee", optOutLine: expect.any(String) });
    expect((await loadFinishChecklist(null)).you).toBe(true);
    expect(screen.getByRole("link", { name: "open Google AI Studio" }).getAttribute("href")).toBe("https://aistudio.google.com/apikey");
  });

  it("never retries a test email whose outcome is unclear, and asks to check the inbox", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport(
      [{ ok: true, data: status() }, new TypeError("Failed to fetch"), { ok: true, data: status() }],
      { probe: true },
    );
        render(<FinishSetupScreen />);
    await click(user, "Send test email");
    await screen.findByText(/may or may not have gone out\. Check your inbox/);
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "sendTestEmail", "getStatus"]);
    expect(screen.getByRole("button", { name: "Send test email" })).toHaveProperty("disabled", true);
    await click(user, "I checked: it didn't arrive");
    expect(screen.getByRole("button", { name: "Send test email" })).toHaveProperty("disabled", false);
    expect(await loadSender()).not.toBeNull();
  });

  it("lets the user say a timed-out test email arrived, which ticks it off", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: status() }, "hang", { ok: true, data: status() }]);
        render(<FinishSetupScreen />);
    await click(user, "Send test email");
    await screen.findByText(/may still have gone out/);
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "sendTestEmail", "getStatus"]);
    await click(user, "It arrived");
    expect(screen.queryByText(/may still have gone out/)).toBeNull();
    expect(await testEmailConfirmedItem.getValue()).toBe(true);
  });

  it("accepts a test email Gmail accepted earlier today when the daily test limit is reached", async () => {
    const user = userEvent.setup();
    // The sheet's time zone is the viewer's here. "Earlier today": a minute ago, or
    // just after local midnight when the test runs in its first minute.
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const earlier = new Date(Math.max(Date.now() - 60_000, midnight.getTime() + 1)).toISOString();
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport([
      { ok: true, data: status({ sheetTimeZone: zone }) }, // mount: from a 1.1.1 sender, no lastTestEmailAt
      { ok: false, error: "test_limit_reached" },
      { ok: true, data: status({ sheetTimeZone: zone, lastTestEmailAt: earlier }) },
    ]);
        render(<FinishSetupScreen />);
    await screen.findByRole("button", { name: "Send test email" });
    expect(screen.queryByRole("button", { name: "I already received a test email today" })).toBeNull();
    await click(user, "Send test email");
    await screen.findByText(/already sent 3 test emails today/);
    await click(user, "I already received a test email today");
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "sendTestEmail", "getStatus"]);
    expect(await testEmailConfirmedItem.getValue()).toBe(true);
    expect(screen.queryByText(/already sent 3 test emails today/)).toBeNull();
  });

  it("offers it on arrival only for a test email from today in the Sheet's time zone", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    
    fakeTransport([{ ok: true, data: status({ sheetTimeZone: zone, lastTestEmailAt: new Date(Date.now() - 2 * 86_400_000).toISOString() }) }]);
    const { unmount } = render(<FinishSetupScreen />);
    await screen.findByRole("button", { name: "Send test email" });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "I already received a test email today" })).toBeNull();
    unmount();

    fakeTransport([{ ok: true, data: status({ sheetTimeZone: zone, lastTestEmailAt: new Date().toISOString() }) }]);
    render(<FinishSetupScreen />);
    await screen.findByRole("button", { name: "I already received a test email today" });
  });
});
