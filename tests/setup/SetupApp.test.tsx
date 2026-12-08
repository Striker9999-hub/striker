// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { SetupApp } from "@/entrypoints/setup/SetupApp";
import { clampSendSettings } from "@/shared/limits";
import { connectSender, loadSender } from "@/utils/connection";
import { loadSendSettings } from "@/utils/settings";
import { loadSetupProgress, saveSetupStep, setupProgressItem, startingCapItem } from "@/utils/setup";
import { CODE, fakeTransport, status } from "../utils/fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

const click = async (user: ReturnType<typeof userEvent.setup>, name: string | RegExp) =>
  user.click(await screen.findByRole("button", { name }));
/** The step heading's text without its section chevron (▸/▾, aria-hidden). */
const heading = () =>
  screen
    .getAllByRole("heading", { level: 2 })
    .map((h) => (h.textContent ?? "").replace(/^[▸▾]/, ""))
    .find((t) => t.startsWith("Step "))!;

describe("SetupApp", () => {
  it("walks from welcome to a received test email and records everything", async () => {
    const user = userEvent.setup();
    const sheet = clampSendSettings({ sendWindow: { start: "10:00" } });
    const t = fakeTransport([
      { ok: true, data: status({ settings: sheet }) }, // connect
      { ok: true, data: { settings: clampSendSettings({ dailySends: 10, sendWindow: { start: "10:00" } }) } }, // pace
      { ok: true, data: { sentAt: "2026-12-03T08:00:00.000Z", to: "g•••@gmail.com" } }, // test email
    ]);
    render(<SetupApp />);
    await click(user, "Start");
    expect(heading()).toMatch(/Step 2 of 12: Create your Sheet/);
    expect(screen.getByRole("link", { name: "sheets.new" })).toBeTruthy();
    expect(screen.getAllByText("Does the Sheet's name matter?")).toHaveLength(2); // the step and the FAQ
    await click(user, "Done, my Sheet is open");
    expect(heading()).toMatch(/Step 3 of 12: Add the sender script/);
    await click(user, "Script saved");
    expect(heading()).toMatch(/Step 4 of 12: Create the tabs/);
    expect(screen.getByText(/Installing the extension doesn't create them; only Set up \/ repair does/)).toBeTruthy();
    expect(screen.getByText(/Google hasn't verified this app/)).toBeTruthy();
    await click(user, "Tabs created");
    expect(heading()).toMatch(/Step 5 of 12: Deploy the web app/);
    await click(user, "Deployed");
    expect(screen.getByText(/the address of your own sender and ends in/)).toBeTruthy();

    const check = screen.getByLabelText(/Check the URL/);
    await user.type(check, "https://script.google.com/macros/s/AKfycbTestDeployment0123456789abcdef/dev");
    expect(screen.getByText(/the \/dev test URL/)).toBeTruthy();
    await user.clear(check);
    await user.type(check, "https://script.google.com/macros/s/AKfycbTestDeployment0123456789abcdef/exec");
    expect(screen.getByText(/That's a web app URL/)).toBeTruthy();
    await click(user, "Pasted");
    await click(user, "I have the code");

    expect(heading()).toMatch(/Connect/);
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    await user.type(screen.getByLabelText("Connection code"), CODE);
    await click(user, "Connect");
    await screen.findByText("Connected to your sender.");
    expect(screen.getByText("Europe/London")).toBeTruthy();
    expect(screen.getByText("On (1 test address)")).toBeTruthy();
    await click(user, "Next");

    expect(heading()).toMatch(/Sending pace/);
    expect(screen.getByRole("group", { name: "Your Sheet's pace" }).textContent).toMatch(/set to 40 emails a day/);
    await user.click(screen.getByLabelText("Yes"));
    expect(screen.getByLabelText("Emails per day")).toHaveProperty("value", "10");
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    await click(user, "Change my Sheet from 40 to 10 a day");
    await screen.findByText(/Saved\. Your sender now uses: 10\/day/);
    // Only the cap changed: the Sheet's other settings were kept.
    expect(t.calls[1]!.body).toMatchObject({ action: "pushSettings", payload: { dailySends: 10, sendWindow: { start: "10:00" } } });
    expect(await startingCapItem.getValue()).toMatchObject({ dailySends: 10 });
    expect((await loadSendSettings()).dailySends).toBe(10);
    await click(user, "Next");

    expect(await screen.findByText(/Free-tier privacy notice/)).toBeTruthy();
    await click(user, "Next (or skip)");

    await click(user, "Send test email");
    await screen.findByText(/Sent to g•••@gmail\.com/);
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    await click(user, "It didn't arrive");
    expect(screen.getByText(/Your Spam folder/)).toBeTruthy();
    await click(user, "I got it");
    await click(user, "Next");

    expect(screen.getByText(/only your test addresses receive email/)).toBeTruthy();
    await click(user, "Finish setup");
    await screen.findByText("Setup is complete.");
    const p = await setupProgressItem.getValue();
    expect(p?.completedAt).toBeTruthy();
    expect(p?.completed).toEqual(["welcome", "copy", "script", "tabs", "deploy", "url", "code", "connect", "pace", "ai", "test", "done"]);
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "pushSettings", "sendTestEmail"]);
  }, 30_000);

  it("keeps the Sheet's pace on a new setup without sending anything to it", async () => {
    const user = userEvent.setup();
    const sheet = clampSendSettings({ dailySends: 10, sendWindow: { start: "10:00" } });
    await connectSender({ code: CODE });
    await saveSetupStep(await loadSetupProgress(), "connect", "pace");
    const t = fakeTransport([{ ok: true, data: status({ settings: sheet }) }]);
    render(<SetupApp />);
    const group = await screen.findByRole("group", { name: "Your Sheet's pace" });
    expect(group.textContent).toMatch(/set to 10 emails a day/);
    // Picking "No" suggests 40, but only an explicit change would be sent.
    await user.click(screen.getByLabelText(/No, I send email/));
    expect(screen.getByRole("button", { name: "Change my Sheet from 10 to 40 a day" })).toBeTruthy();
    await click(user, "Keep 10 a day");
    await screen.findByText(/Saved\. Your sender now uses: 10\/day/);
    expect(t.calls.map((c) => c.body!.action)).not.toContain("pushSettings");
    expect((await loadSendSettings()).dailySends).toBe(10);
    expect(await startingCapItem.getValue()).toMatchObject({ dailySends: 10 });
  });

  it("resumes at the saved step, and earlier steps stay reachable", async () => {
    const user = userEvent.setup();
    let p = await loadSetupProgress();
    for (const [done, next] of [["welcome", "copy"], ["copy", "deploy"], ["deploy", "url"]] as const) p = await saveSetupStep(p, done, next);
    render(<SetupApp />);
    expect((await screen.findAllByRole("heading", { level: 2 }))[0]!.textContent).toMatch(/Step 6 of 12/);
    expect(screen.getByRole("button", { name: /^11\. Test email/ })).toHaveProperty("disabled", true);
    await click(user, /^2\. Create your Sheet/);
    expect(heading()).toMatch(/Step 2 of 12/);
  });

  it("won't continue past Connect while a scope is missing or the sender is too old", async () => {
    await connectSender({ code: CODE });
    for (const reply of [status({ needsAuthorization: true }), { ...status(), version: "1.0.0" }]) {
      cleanup();
      fakeTransport([{ ok: true, data: reply }]);
      await setupProgressItem.setValue({ step: "connect", completed: ["welcome", "copy", "deploy", "url", "code"] });
      render(<SetupApp />);
      await screen.findByText("Connected to your sender.");
      expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    }
    expect(screen.getByText(/older than this extension/)).toBeTruthy();
  });

  it("never retries a test email whose outcome is unclear, and asks to check the inbox", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport(
      [{ ok: true, data: status() }, new TypeError("Failed to fetch"), { ok: true, data: status() }],
      { probe: true },
    );
    await setupProgressItem.setValue({ step: "test", completed: [] });
    render(<SetupApp />);
    await click(user, "Send test email");
    await screen.findByText(/may or may not have gone out\. Check your inbox/);
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "sendTestEmail", "getStatus"]);
    expect(screen.getByRole("button", { name: "Send test email" })).toHaveProperty("disabled", true);
    await click(user, "I checked: it didn't arrive");
    expect(screen.getByRole("button", { name: "Send test email" })).toHaveProperty("disabled", false);
    expect(await loadSender()).not.toBeNull();
  });

  it("lets the user say a timed-out test email arrived, so Next becomes active", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: status() }, "hang", { ok: true, data: status() }]);
    await setupProgressItem.setValue({ step: "test", completed: [] });
    render(<SetupApp />);
    await click(user, "Send test email");
    await screen.findByText(/may still have gone out/);
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "sendTestEmail", "getStatus"]);
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    await click(user, "It arrived");
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", false);
    expect(screen.queryByText(/may still have gone out/)).toBeNull();
    await click(user, "Next");
    expect(heading()).toMatch(/Step 12 of 12: Done/);
    expect((await loadSetupProgress()).completed).toContain("test");
  });

  it("answers the common questions and links the setup guide", async () => {
    render(<SetupApp />);
    const faq = await screen.findByRole("region", { name: "Questions" });
    expect(within(faq).getByText("Does the Sheet's name matter?")).toBeTruthy();
    expect(within(faq).getByText(/created when you run Striker → Set up \/ repair in the Sheet/)).toBeTruthy();
    expect(within(faq).getByRole("link", { name: "setup guide" }).getAttribute("href")).toMatch(/docs\/setup-guide\.md$/);
    expect(screen.getByRole("link", { name: "Setup guide with pictures" })).toBeTruthy();
  });

  it("jumps from Welcome straight to Connect for users who already have a code", async () => {
    const user = userEvent.setup();
    render(<SetupApp />);
    await click(user, "I already have a connection code");
    expect(heading()).toMatch(/Step 8 of 12: Connect/);
    expect(await loadSetupProgress()).toMatchObject({ step: "connect", completed: ["welcome"] });
    await click(user, "Back");
    expect(heading()).toMatch(/Step 7 of 12/);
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
    await setupProgressItem.setValue({ step: "test", completed: [] });
    render(<SetupApp />);
    await screen.findByRole("button", { name: "Send test email" });
    expect(screen.queryByRole("button", { name: "I already received a test email today" })).toBeNull();
    await click(user, "Send test email");
    await screen.findByText(/already sent 3 test emails today/);
    await click(user, "I already received a test email today");
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "sendTestEmail", "getStatus"]);
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", false);
    expect(screen.queryByText(/already sent 3 test emails today/)).toBeNull();
  });

  it("offers it on arrival only for a test email from today in the Sheet's time zone", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    await setupProgressItem.setValue({ step: "test", completed: [] });

    fakeTransport([{ ok: true, data: status({ sheetTimeZone: zone, lastTestEmailAt: new Date(Date.now() - 2 * 86_400_000).toISOString() }) }]);
    const { unmount } = render(<SetupApp />);
    await screen.findByRole("button", { name: "Send test email" });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("button", { name: "I already received a test email today" })).toBeNull();
    unmount();

    fakeTransport([{ ok: true, data: status({ sheetTimeZone: zone, lastTestEmailAt: new Date().toISOString() }) }]);
    render(<SetupApp />);
    await screen.findByRole("button", { name: "I already received a test email today" });
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
  });
});
