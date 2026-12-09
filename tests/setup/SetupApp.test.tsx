// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { SetupApp } from "@/entrypoints/setup/SetupApp";
import { WelcomeScreen } from "@/screens/WelcomeScreen";
import { connectSender, loadSender } from "@/utils/connection";
import { pendingConnectionItem } from "@/utils/handoff";
import { loadPreferences } from "@/utils/profileStore";
import { appUrl } from "@/utils/appNav";
import { APPS_SCRIPT_API_SETTING_URL, loadSetupProgress, setupProgressItem, startingCapItem, templateCopyUrl } from "@/utils/setup";
import { CODE, fakeTransport, status } from "../utils/fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

const click = async (user: ReturnType<typeof userEvent.setup>, name: string | RegExp) =>
  user.click(await screen.findByRole("button", { name }));
const heading = () =>
  screen
    .getAllByRole("heading", { level: 2 })
    .map((h) => h.textContent ?? "")
    .find((t) => t.startsWith("Step "))!;
const openTabs = async () => (await browser.tabs.query({})).map((t) => t.url);
const handOver = (sheetName = "My Striker Sheet") =>
  pendingConnectionItem.setValue({ code: CODE, sheetName, receivedAt: new Date().toISOString() });

describe("welcome page (M11)", () => {
  it("says what setup creates and where, then starts the wizard", async () => {
    const user = userEvent.setup();
    render(<WelcomeScreen />);
    expect(await screen.findByText(/Striker has no server/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Privacy policy" }).getAttribute("href")).toMatch(/github\.io\/striker\/privacy\.html$/);
    await click(user, "Start setup");
    expect(await openTabs()).toContain(appUrl("/setup"));
  });
});

describe("SetupApp (M11 wizard)", () => {
  it("path A: copy, the API setting, the code handed over and confirmed, then you and your signature", async () => {
    const user = userEvent.setup();
    render(<SetupApp />);
    await screen.findByText("Step 1 of 7: Copy the Striker Sheet");
    expect(screen.getByRole("button", { name: "I've made my copy" })).toHaveProperty("disabled", true);
    await click(user, "Make my copy");
    expect(await openTabs()).toContain(templateCopyUrl());
    expect(screen.getByRole("img", { name: /click Make a copy/ })).toBeTruthy();
    await click(user, "I've made my copy");

    await screen.findByText("Step 2 of 7: Turn on one Google setting");
    await click(user, "Open the setting");
    expect(await openTabs()).toContain(APPS_SCRIPT_API_SETTING_URL);
    await click(user, "It's on");

    await screen.findByText("Step 3 of 7: Set up in your Sheet");
    expect(screen.getByText(/Waiting for your Sheet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    const t = fakeTransport([{ ok: true, data: status() }]);
    await handOver();
    const card = await screen.findByRole("region", { name: "Connect to the sender in “My Striker Sheet”?" });
    expect(await loadSender()).toBeNull(); // nothing saved before the confirmation
    await user.click(within(card).getByRole("button", { name: "Connect" }));
    await screen.findByText("Step 4 of 7: Connect AI (optional)");
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus"]);
    expect(await loadSender()).not.toBeNull();
    expect(await pendingConnectionItem.getValue()).toBeNull();
    expect(await loadSetupProgress()).toMatchObject({ step: "ai", completed: ["copy", "api", "connect"] });
    expect(screen.getByRole("link", { name: "open Google AI Studio" }).getAttribute("href")).toBe("https://aistudio.google.com/apikey");
    await click(user, "Next");

    await screen.findByText("Step 5 of 7: You and your signature");
    await user.type(await screen.findByLabelText("Your name"), "SAM LEE");
    await user.type(screen.getByLabelText("Signature"), "Sam Lee");
    await click(user, "Save and continue");
    await screen.findByText("Step 6 of 7: Send yourself a test email");
    expect(await loadPreferences()).toMatchObject({ yourName: "Sam Lee", signature: "Sam Lee", optOutLine: expect.any(String) });
  });

  it("asks for a name and signature before going on", async () => {
    const user = userEvent.setup();
    await setupProgressItem.setValue({ step: "you", completed: [] });
    render(<SetupApp />);
    await click(user, "Save and continue");
    expect(await screen.findByText(/Enter your name as recipients should see it/)).toBeTruthy();
    expect(heading()).toBe("Step 5 of 7: You and your signature");
  });

  it("Not mine drops a handed-over code without saving it", async () => {
    const user = userEvent.setup();
    await handOver("Someone else's Sheet");
    render(<SetupApp />);
    await click(user, "Not mine");
    expect(await pendingConnectionItem.getValue()).toBeNull();
    expect(await loadSender()).toBeNull();
    expect(screen.queryByText(/Connect to the sender in/)).toBeNull();
  });

  it("ignores a handed-over code older than 30 minutes", async () => {
    await pendingConnectionItem.setValue({ code: CODE, sheetName: "Old", receivedAt: new Date(Date.now() - 31 * 60_000).toISOString() });
    render(<SetupApp />);
    await screen.findByText(/Step 1 of 7/);
    expect(screen.queryByText(/Connect to the sender in/)).toBeNull();
    expect(await pendingConnectionItem.getValue()).toBeNull();
  });

  it("path B: skipping the setting shows how to deploy by hand, and the code can be pasted", async () => {
    const user = userEvent.setup();
    await setupProgressItem.setValue({ step: "api", completed: ["copy"] });
    render(<SetupApp />);
    await click(user, "Skip: I'll deploy the sender by hand");
    expect(heading()).toBe("Step 3 of 7: Set up in your Sheet");
    expect(await loadSetupProgress()).toMatchObject({ manual: true });
    expect(screen.getByText("Deploying by hand")).toBeTruthy();
    expect(screen.getByRole("img", { name: /Who has access Anyone/ })).toBeTruthy();
    await click(user, "Paste the connection code instead");
    fakeTransport([{ ok: true, data: status() }]);
    await user.type(screen.getByLabelText("Connection code"), CODE);
    await click(user, "Connect");
    await screen.findByText(/Connected to your sender \(version/);
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", false);
  });

  it("won't continue past Set up while a permission is missing or the sender is too old", async () => {
    await connectSender({ code: CODE });
    for (const reply of [status({ needsAuthorization: true }), { ...status(), version: "1.0.0" }]) {
      cleanup();
      fakeTransport([{ ok: true, data: reply }]);
      await setupProgressItem.setValue({ step: "connect", completed: ["copy", "api"] });
      render(<SetupApp />);
      await screen.findByText(/Waiting for your Sheet/);
      expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    }
    expect(screen.getByText(/too old for this extension/)).toBeTruthy();
  });

  it("finishes with the Sheet's pace as the starting cap and points to contacts", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    fakeTransport([{ ok: true, data: status() }]);
    await setupProgressItem.setValue({ step: "done", completed: ["copy", "api", "connect", "ai", "you", "test"] });
    render(<SetupApp />);
    await click(user, "Finish setup");
    await click(user, "Import your contacts");
    expect(await startingCapItem.getValue()).toMatchObject({ dailySends: status().settings.dailySends });
    expect((await loadSetupProgress()).completedAt).toBeTruthy();
  });

  it("keeps a finished older setup finished", async () => {
    await setupProgressItem.setValue({ step: "pace" as never, completed: ["welcome" as never], completedAt: "2026-12-01T00:00:00.000Z" });
    render(<SetupApp />);
    expect(await screen.findByText("Setup is complete.")).toBeTruthy();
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
    expect(heading()).toMatch(/Step 7 of 7: You're ready/);
    expect((await loadSetupProgress()).completed).toContain("test");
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

describe("naming the Sheet and an existing setup (M11, sender 1.16.0)", () => {
  it("saves the name from step 1, and names the copy once connected", async () => {
    const user = userEvent.setup();
    render(<SetupApp />);
    const field = await screen.findByLabelText("Sheet name");
    expect((field as HTMLInputElement).value).toBe("Striker");
    await user.clear(field);
    await user.type(field, "Striker – Sales");
    await click(user, "I already have my copy");
    expect(await loadSetupProgress()).toMatchObject({ step: "api", sheetName: "Striker – Sales" });
    cleanup();

    await setupProgressItem.setValue({ step: "connect", completed: ["copy", "api"], sheetName: "Striker – Sales" });
    const t = fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const url = "https://docs.google.com/spreadsheets/d/1x/edit";
    fakeTransport([
      { ok: true, data: status({ version: "1.16.0", sheetName: "Copy of Striker", sheetUrl: url }) },
      { ok: true, data: { renamed: true, name: "Striker – Sales", url } },
    ]);
    render(<SetupApp />);
    expect((await screen.findAllByText(/“Striker – Sales”/)).length).toBeGreaterThan(0);
    const link = await screen.findByRole("link", { name: "Striker – Sales" });
    expect(link.getAttribute("href")).toBe(url);
    expect(await loadSetupProgress()).toMatchObject({ sheet: { name: "Striker – Sales", url } });
    void t;
  });

  it("keeps a name the user already chose, and doesn't rename with an older sender", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    await setupProgressItem.setValue({ step: "connect", completed: ["copy", "api"], sheetName: "Striker" });
    const url = "https://docs.google.com/spreadsheets/d/1y/edit";
    const t = fakeTransport([
      { ok: true, data: status({ version: "1.16.0", sheetName: "My job search", sheetUrl: url }) },
      { ok: true, data: { renamed: false, name: "My job search", url } },
    ]);
    render(<SetupApp />);
    await screen.findByRole("link", { name: "My job search" });
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "renameSheet"]);
    cleanup();

    await setupProgressItem.setValue({ step: "connect", completed: ["copy", "api"] });
    const old = fakeTransport([{ ok: true, data: status({ version: "1.15.1" }) }]);
    render(<SetupApp />);
    await screen.findByText(/Connected to your sender/);
    expect(old.calls.map((c) => c.body!.action)).toEqual(["getStatus"]);
  });

  it("when already connected and set up, says so instead of starting the wizard", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    await setupProgressItem.setValue({ step: "done", completed: ["done"], completedAt: "2026-12-01T00:00:00.000Z" });
    const t = fakeTransport([{ ok: true, data: status({ version: "1.16.0", sheetName: "Copy of Striker", sheetUrl: "https://docs.google.com/spreadsheets/d/1z/edit" }) }]);
    render(<SetupApp />);
    expect(await screen.findByRole("heading", { name: "You're already set up" })).toBeTruthy();
    await screen.findByRole("link", { name: "Copy of Striker" });
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus"]); // an existing setup is never renamed
    await click(user, "Set up another sender");
    await screen.findByText("Step 1 of 7: Copy the Striker Sheet");
    expect(await loadSetupProgress()).toMatchObject({ step: "copy", another: true, completedAt: "2026-12-01T00:00:00.000Z" });
    expect(await loadSender()).not.toBeNull();
  });

  it("the welcome page says so too", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    render(<WelcomeScreen />);
    expect(await screen.findByRole("heading", { name: "You're already set up" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Set up another sender" })).toBeTruthy();
  });
});
