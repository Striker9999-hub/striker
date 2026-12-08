// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { App } from "@/entrypoints/sidepanel/App";
import { appUrl } from "@/utils/appNav";
import { connectSender } from "@/utils/connection";
import { saveBatch } from "@/utils/draftStore";
import { loadSetupProgress, markSetupComplete, saveSetupStep } from "@/utils/setup";
import { CODE, fakeTransport, status } from "../utils/fakeSender";
import { row } from "../helpers/queueRows";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

async function complete() {
  await markSetupComplete(await loadSetupProgress());
}
const tabs = async () => (await browser.tabs.query({})).map((t) => t.url).filter(Boolean);

describe("side panel (M9 U7)", () => {
  it("one next step: start, then finish setup", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Start setup" }));
    expect(await tabs()).toEqual([appUrl("/setup")]);
    expect(screen.queryByRole("region", { name: /Sending/ })).toBeNull();
    cleanup();
    await saveSetupStep(await loadSetupProgress(), "welcome", "copy");
    render(<App />);
    expect(await screen.findByRole("button", { name: "Finish setup" })).toBeTruthy();
  });

  it("asks to connect the sender when setup is done but this browser isn't connected", async () => {
    await complete();
    render(<App />);
    expect(await screen.findByRole("button", { name: "Connect your sender" })).toBeTruthy();
    expect(screen.getByText(/isn't connected to your sender/)).toBeTruthy();
  });

  it("shows the status line, today's count, replies, and acts on emails to check", async () => {
    await connectSender({ code: CODE });
    await complete();
    fakeTransport([
      {
        ok: true,
        data: status({
          version: "1.4.0",
          idleReason: "cap reached",
          sentToday: 10,
          dailyCap: 10,
          counts: { queued: 3, scheduled: 0, sending: 0, sent: 10, failed: 0, skipped: 0, uncertain: 2 },
          needsAuthorization: true,
        }),
      },
      { ok: true, data: { items: [row({ id: "a", to: "a@x.co", status: "sent" }), row({ id: "b", to: "b@x.co", status: "sent" })], outcomes: [{ to: "a@x.co", outcomes: ["replied"] }] } },
    ]);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("Daily limit reached (10/10). Continues tomorrow.")).toBeTruthy();
    expect(screen.getByText("Sent today: 10 of 10")).toBeTruthy();
    expect(screen.getByText(/Google access is incomplete/)).toBeTruthy();
    expect(screen.getByText("Test mode")).toBeTruthy();
    expect(await screen.findByText("Replies: 1 (what you marked)")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Check 2 emails" }));
    expect(await tabs()).toEqual([appUrl("/campaigns/all")]);
  });

  it("never shows a past next-send time outside 'waiting for gap'", async () => {
    await connectSender({ code: CODE });
    await complete();
    fakeTransport([{ ok: true, data: status({ idleReason: "outside window", nextSendAt: "2026-12-02T11:17:23.768Z" }) }]);
    render(<App />);
    expect(await screen.findByText("Waiting for the sending window (Mon–Fri 09:00–17:00).")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d\d:17/);
  });

  it("explains errors, with a refresh", async () => {
    const user = userEvent.setup();
    await complete();
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: false, error: "unauthorized" }, { ok: true, data: status() }]);
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/secret doesn't match/);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Running · nothing waiting to send")).toBeTruthy();
    expect(t.calls).toHaveLength(2);
  });

  it("the next step follows the campaign: review, then start a campaign; Open Striker opens Home", async () => {
    await connectSender({ code: CODE });
    await complete();
    fakeTransport([{ ok: true, data: status() }]);
    const draft = (state: "drafted" | "pending", i: number) => ({ id: `d${i}`, listId: "L", contactId: `c${i}`, email: `x${i}@a.example`, fields: {}, company: { key: "a", name: "A", domain: null }, mode: "template" as const, state, subject: "s", text: "t", edited: false });
    await saveBatch({ id: "b2", campaignId: "b2", createdAt: "", updatedAt: "", drafts: [draft("drafted", 3), draft("drafted", 4)] });
    await browser.storage.local.set({ draftCurrent: "b2" });
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Review 2 emails" }));
    expect(await tabs()).toEqual([appUrl("/campaigns/current/review")]);
    await browser.storage.local.remove("draftCurrent");
    expect(await screen.findByRole("button", { name: "Start a campaign" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open Striker" }));
    expect((await tabs()).at(-1)).toBe(appUrl("/home"));
  });
});

describe("side panel controls (M7)", () => {
  async function ready(first: Parameters<typeof status>[0]) {
    await connectSender({ code: CODE });
    await complete();
    return fakeTransport([{ ok: true, data: status(first) }]);
  }

  it("pauses, then resumes, showing the returned status", async () => {
    const t = await ready({ idleReason: "waiting for gap", nextSendAt: new Date(Date.now() + 3 * 60_000).toISOString() });
    const user = userEvent.setup();
    render(<App />);
    const pause = await screen.findByRole("button", { name: "Pause sending" });
    t.replies.push({ ok: true, data: status({ paused: true, pauseReason: "user", idleReason: "paused" }) });
    await user.click(pause);
    expect(await screen.findByText("Paused by you.")).toBeTruthy();
    expect(screen.getByText(/the gap between emails starts again/)).toBeTruthy();
    t.replies.push({ ok: true, data: status({ idleReason: "waiting for gap", nextSendAt: new Date(Date.now() + 5 * 60_000).toISOString() }) });
    await user.click(screen.getByRole("button", { name: "Resume sending" }));
    expect(await screen.findByRole("button", { name: "Pause sending" })).toBeTruthy();
    expect(t.calls.map((c) => c.body?.action)).toEqual(["getStatus", "pause", "resume"]);
  });

  it("a pause by the sender becomes the next step; asks before resuming after bounces; no resume without access", async () => {
    const t = await ready({ paused: true, pauseReason: "bounces", idleReason: "paused" });
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole("button", { name: "See why sending paused" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Resume sending" }));
    const dialog = screen.getByRole("dialog", { name: "Resume sending?" });
    expect(within(dialog).getByText(/checking the bounced addresses/)).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(t.calls.map((c) => c.body?.action)).toEqual(["getStatus"]);
    cleanup();

    fakeTransport([{ ok: true, data: status({ paused: true, pauseReason: "auth", idleReason: "paused", needsAuthorization: true }) }]);
    render(<App />);
    expect(((await screen.findByRole("button", { name: "Resume sending" })) as HTMLButtonElement).disabled).toBe(true);
  });
});
