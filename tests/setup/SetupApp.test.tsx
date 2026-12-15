// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { SetupApp } from "@/entrypoints/setup/SetupApp";
import { WelcomeScreen } from "@/screens/WelcomeScreen";
import { connectSender, loadSender } from "@/utils/connection";
import { pendingConnectionItem } from "@/utils/handoff";
import { appUrl } from "@/utils/appNav";
import { loadSetupProgress, setupProgressItem, startingCapItem, templateCopyUrl } from "@/utils/setup";
import { CODE, fakeTransport, status } from "../utils/fakeSender";
import { clampSendSettings } from "@/shared/limits";
import { loadSendSettings } from "@/utils/settings";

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

describe("SetupApp (two-step wizard)", () => {
  it("copy, then Set up in the Sheet one part at a time; the handed-over code connects by itself", async () => {
    const user = userEvent.setup();
    render(<SetupApp />);
    await screen.findByText("Step 1 of 3: Copy the Striker Sheet");
    expect(screen.queryByLabelText("Sheet name")).toBeNull();
    expect(screen.getByRole("button", { name: "I've made my copy" })).toHaveProperty("disabled", true);
    await click(user, "Make my copy");
    expect(await openTabs()).toContain(templateCopyUrl());
    expect(screen.getByRole("img", { name: /click Make a copy/ })).toBeTruthy();
    await click(user, "I've made my copy");

    await screen.findByText("Step 2 of 3: Connect your Sheet");
    expect(screen.getByRole("heading", { name: "1. Open Set up in your Sheet" })).toBeTruthy();
    await click(user, "Done");
    expect(screen.getByRole("heading", { name: "2. Allow access" })).toBeTruthy();
    expect(screen.getByRole("img", { name: /Go to Striker \(unsafe\)/ })).toBeTruthy();
    await click(user, "I clicked Allow");
    expect(screen.getByRole("heading", { name: "3. Connect" })).toBeTruthy();
    expect(screen.getByText(/Waiting for your Sheet/)).toBeTruthy();

    const t = fakeTransport([{ ok: true, data: status() }]);
    await handOver();
    await screen.findByText("Step 3 of 3: You're connected");
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus"]);
    expect(await loadSender()).not.toBeNull();
    expect(await pendingConnectionItem.getValue()).toBeNull();
    expect(await loadSetupProgress()).toMatchObject({ step: "done", completed: ["copy", "connect"] });
  });

  it("asks before a handed-over code replaces a connected sender; Not mine drops it", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const before = await loadSender();
    await setupProgressItem.setValue({ step: "connect", completed: ["copy"], another: true });
    await handOver("Someone else's Sheet");
    render(<SetupApp />);
    const card = await screen.findByRole("region", { name: "Connect to the sender in “Someone else's Sheet”?" });
    expect(within(card).getByText(/instead of the one it's connected to now/)).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Not mine" }));
    expect(await pendingConnectionItem.getValue()).toBeNull();
    expect((await loadSender())?.connectedAt).toBe(before?.connectedAt); // not reconnected
    expect(screen.queryByText(/Connect to the sender in/)).toBeNull();
  });

  it("ignores a handed-over code older than 30 minutes", async () => {
    await pendingConnectionItem.setValue({ code: CODE, sheetName: "Old", receivedAt: new Date(Date.now() - 31 * 60_000).toISOString() });
    render(<SetupApp />);
    await screen.findByText(/Step 1 of 3/);
    expect(screen.queryByText(/Connecting to/)).toBeNull();
    expect(await pendingConnectionItem.getValue()).toBeNull();
    expect(await loadSender()).toBeNull();
  });

  it("the code can be pasted instead", async () => {
    const user = userEvent.setup();
    await setupProgressItem.setValue({ step: "connect", completed: ["copy"] });
    render(<SetupApp />);
    await click(user, "Done");
    await click(user, "I clicked Allow");
    await click(user, "Paste the connection code instead");
    fakeTransport([{ ok: true, data: status() }]);
    await user.type(screen.getByLabelText("Connection code"), CODE);
    await click(user, "Connect");
    await screen.findByText("Step 3 of 3: You're connected");
    expect(await loadSender()).not.toBeNull();
  });

  it("says when a permission is missing or the sender is too old", async () => {
    await connectSender({ code: CODE });
    for (const [reply, text] of [
      [status({ needsAuthorization: true }), /needs permission/],
      [{ ...status(), version: "1.0.0" }, /too old for this extension/],
    ] as const) {
      cleanup();
      fakeTransport([{ ok: true, data: reply }]);
      await setupProgressItem.setValue({ step: "connect", completed: ["copy"] });
      render(<SetupApp />);
      expect(await screen.findByText(text)).toBeTruthy();
    }
  });

  it("finishes with the Sheet's pace and settings (New York for unknown locations) and goes Home", async () => {
    const user = userEvent.setup();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const sheet = clampSendSettings({ dailySends: 12, sendWindow: { fallbackTimeZone: "America/New_York" } });
    fakeTransport([{ ok: true, data: status({ settings: sheet }) }]);
    await setupProgressItem.setValue({ step: "done", completed: ["copy", "connect"] });
    render(<SetupApp />);
    expect(await screen.findByText(/Striker is connected to your Sheet/)).toBeTruthy();
    await click(user, "Go to Home");
    expect(await startingCapItem.getValue()).toMatchObject({ dailySends: 12 });
    expect(await loadSendSettings()).toEqual(sheet);
    expect((await loadSetupProgress()).completedAt).toBeTruthy();
    expect(await openTabs()).toContain(appUrl("/home"));
  });

  it("keeps a finished older setup finished, and moves an old 7-step wizard onto the new steps", async () => {
    await setupProgressItem.setValue({ step: "pace" as never, completed: ["welcome" as never], completedAt: "2026-12-01T00:00:00.000Z" });
    render(<SetupApp />);
    expect(await screen.findByText("Setup is complete.")).toBeTruthy();
    cleanup();
    await setupProgressItem.setValue({ step: "api" as never, completed: ["copy"] });
    expect(await loadSetupProgress()).toEqual({ step: "connect", completed: ["copy"] });
    await setupProgressItem.setValue({ step: "you" as never, completed: ["copy", "api" as never, "connect", "ai" as never] });
    expect(await loadSetupProgress()).toEqual({ step: "done", completed: ["copy", "connect"] });
  });
});

describe("naming the Sheet and an existing setup (sender 1.16.0)", () => {
  it("names the copy “Striker” once connected, and keeps a name the user already chose", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    await setupProgressItem.setValue({ step: "done", completed: ["copy", "connect"] });
    const url = "https://docs.google.com/spreadsheets/d/1x/edit";
    const t = fakeTransport([
      { ok: true, data: status({ version: "1.16.0", sheetName: "Copy of Striker", sheetUrl: url }) },
      { ok: true, data: { renamed: true, name: "Striker", url } },
    ]);
    render(<SetupApp />);
    const link = await screen.findByRole("link", { name: "Striker" });
    expect(link.getAttribute("href")).toBe(url);
    expect(t.calls[1]!.body).toMatchObject({ action: "renameSheet", payload: { name: "Striker" } });
    expect(await loadSetupProgress()).toMatchObject({ sheet: { name: "Striker", url } });
    cleanup();

    await setupProgressItem.setValue({ step: "done", completed: ["copy", "connect"] });
    const old = fakeTransport([{ ok: true, data: status({ version: "1.15.1" }) }]);
    render(<SetupApp />);
    await screen.findByText(/Striker is connected to your Sheet/);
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
    await screen.findByText("Step 1 of 3: Copy the Striker Sheet");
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
