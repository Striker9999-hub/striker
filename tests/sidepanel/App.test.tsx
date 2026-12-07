// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { App } from "@/entrypoints/sidepanel/App";
import { connectSender } from "@/utils/connection";
import { saveNewList } from "@/utils/contacts";
import { validateProfile } from "@/utils/profile";
import { confirmProfile, saveDraft, saveSample } from "@/utils/profileStore";
import { loadSetupProgress, markSetupComplete, saveSetupStep } from "@/utils/setup";
import { saveFailed, saveHeld, saveOutcome } from "@/utils/researchStore";
import { CODE, fakeTransport, status } from "../utils/fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

async function complete() {
  await markSetupComplete(await loadSetupProgress());
}

describe("side panel", () => {
  it("offers to start or continue setup until it is complete", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Start setup" }));
    expect((await browser.tabs.query({})).map((t) => t.url).filter(Boolean)).toEqual([browser.runtime.getURL("/setup.html")]);
    cleanup();
    await saveSetupStep(await loadSetupProgress(), "welcome", "copy");
    render(<App />);
    expect(await screen.findByRole("button", { name: "Continue setup" })).toBeTruthy();
  });

  it("shows the status line, today's count and warnings", async () => {
    await connectSender({ code: CODE });
    await complete();
    fakeTransport([
      {
        ok: true,
        data: status({
          idleReason: "cap reached",
          sentToday: 10,
          dailyCap: 10,
          counts: { queued: 3, scheduled: 0, sending: 0, sent: 10, failed: 0, skipped: 0, uncertain: 2 },
          needsAuthorization: true,
        }),
      },
    ]);
    render(<App />);
    expect(await screen.findByText("Daily limit reached (10/10). Continues tomorrow.")).toBeTruthy();
    expect(screen.getByText("Sent today: 10 of 10")).toBeTruthy();
    expect(screen.getByText(/2 emails may or may not have gone out/)).toBeTruthy();
    expect(screen.getByText(/Google access is incomplete/)).toBeTruthy();
    expect(screen.getByText(/DEV_MODE is on/)).toBeTruthy();
  });

  it("never shows a past next-send time outside 'waiting for gap'", async () => {
    await connectSender({ code: CODE });
    await complete();
    fakeTransport([{ ok: true, data: status({ idleReason: "outside window", nextSendAt: "2026-12-02T11:17:23.768Z" }) }]);
    render(<App />);
    expect(await screen.findByText("Waiting for the sending window (Mon–Fri 09:00–17:00).")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\d\d:17/);
  });

  it("explains a missing connection and errors, with a refresh", async () => {
    const user = userEvent.setup();
    await complete();
    render(<App />);
    expect(await screen.findByText(/isn't connected to your sender/)).toBeTruthy();
    cleanup();

    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: false, error: "unauthorized" }, { ok: true, data: status() }]);
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/secret doesn't match/);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Nothing to send.")).toBeTruthy();
    expect(t.calls).toHaveLength(2);
  });

  it("shows the contact count and opens the contacts page", async () => {
    const user = userEvent.setup();
    await complete();
    render(<App />);
    expect(await screen.findByText("No contacts yet.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Import contacts" }));
    expect((await browser.tabs.query({})).map((t) => t.url).filter(Boolean)).toEqual([browser.runtime.getURL("/contacts.html")]);
    cleanup();
    const c = (email: string, row: number) => ({ email, emailRaw: email, warnings: [], info: [], row });
    await saveNewList({ name: "A", fileName: "a.csv", contacts: [c("a@x.com", 2), c("b@x.com", 3)], rejected: 0 });
    await saveNewList({ name: "B", fileName: "b.csv", contacts: [c("c@x.com", 2)], rejected: 0 });
    render(<App />);
    expect(await screen.findByText("3 contacts in 2 lists")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open contacts" })).toBeTruthy();
  });

  it("shows what drafting still needs and opens the profile page at the first gap", async () => {
    const user = userEvent.setup();
    await complete();
    render(<App />);
    await screen.findByRole("button", { name: "Profile confirmed" });
    const item = (name: string) => screen.getByRole("button", { name }).closest("li")!.textContent;
    expect(item("Profile confirmed")).toBe("○Profile confirmedto do");
    await user.click(screen.getByRole("button", { name: "Set up your profile" }));
    expect((await browser.tabs.query({})).map((t) => t.url).filter(Boolean)).toEqual([`${browser.runtime.getURL("/profile.html")}#resume`]);
    cleanup();

    const profile = validateProfile({ name: "Jane", skills: [{ name: "Go" }] }, "own").profile;
    await confirmProfile(profile);
    await saveDraft(profile, { source: "paste", flagged: 0 });
    await saveSample({ text: "Hi,\nI build things.", greeting: "Hi,", closing: "", callToAction: "", tone: "direct" });
    render(<App />);
    await screen.findByText("A new profile is waiting for you to check and confirm.");
    const item2 = (name: string) => screen.getByRole("button", { name }).closest("li")!.textContent;
    expect([item2("Profile confirmed"), item2("Sample email saved"), item2("Preferences saved")]).toEqual(["✓Profile confirmeddone", "✓Sample email saveddone", "○Preferences savedto do"]);
    await user.click(screen.getByRole("button", { name: "Preferences saved" }));
    expect((await browser.tabs.query({})).map((t) => t.url).filter(Boolean).at(-1)).toBe(`${browser.runtime.getURL("/profile.html")}#preferences`);
  });

  it("summarises research and opens the research page", async () => {
    const user = userEvent.setup();
    await complete();
    render(<App />);
    await screen.findByText("No companies researched yet.");
    cleanup();
    const fact = { kind: "product" as const, text: "Builds robots.", quote: "builds robots", url: "https://acme.example/", label: "confirmed" as const, origin: "research" as const };
    await saveOutcome({ key: "acme.example", domain: "acme.example", name: "Acme", facts: [fact], pages: [], researchedAt: "2026-12-06T12:00:00.000Z" });
    await saveHeld({ key: "beta.example", domain: "beta.example", name: "Beta", reason: "parked", researchedAt: "2026-12-06T12:00:00.000Z" });
    await saveFailed({ key: "gamma.example", domain: "gamma.example", name: "Gamma", note: "Couldn't summarise: Gemini didn't answer in time. Try again.", at: "2026-12-06T12:00:00.000Z" });
    render(<App />);
    await screen.findByText("1 company researched");
    expect(screen.getByText("1 company failed; open research to try again.")).toBeTruthy();
    expect(screen.getByText("1 company needs checking before its contacts can be drafted.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open research" }));
    expect((await browser.tabs.query({})).map((t) => t.url).filter(Boolean).at(-1)).toBe(browser.runtime.getURL("/research.html"));
  });

  it("updates contacts and research while it stays open", async () => {
    await complete();
    render(<App />);
    await screen.findByText("No contacts yet.");
    await screen.findByText("No companies researched yet.");
    await saveNewList({ name: "Leads", fileName: "leads.csv", rejected: 0, contacts: [{ email: "ann@acme.example", emailRaw: "ann@acme.example", warnings: [], info: [], row: 2 }] });
    await screen.findByText("1 contact in 1 list");
    const fact = { kind: "product" as const, text: "Builds robots.", quote: "builds robots", url: "https://acme.example/", label: "confirmed" as const, origin: "research" as const };
    await saveOutcome({ key: "acme.example", domain: "acme.example", name: "Acme", facts: [fact], pages: [], researchedAt: "2026-12-06T12:00:00.000Z" });
    await screen.findByText("1 company researched");
  });

  it("summarises drafts and opens the Drafts page", async () => {
    const user = userEvent.setup();
    await complete();
    render(<App />);
    await screen.findByText("No drafts yet.");
    const { saveBatch } = await import("@/utils/draftStore");
    const draft = (state: "drafted" | "pending" | "queued", i: number) => ({ id: `d${i}`, listId: "L", contactId: `c${i}`, email: `x${i}@a.example`, fields: {}, company: { key: "a", name: "A", domain: null }, mode: "ai" as const, state, subject: "s", text: "t", edited: false });
    await saveBatch({ id: "b1", campaignId: "b1", createdAt: "2026-12-05T10:00:00.000Z", updatedAt: "", queuedAt: "2026-12-05T11:00:00.000Z", drafts: [draft("queued", 1), draft("queued", 2)] });
    await saveBatch({ id: "b2", campaignId: "b2", createdAt: "2026-12-06T10:00:00.000Z", updatedAt: "", drafts: [draft("drafted", 3), draft("pending", 4)] });
    await screen.findByText("Open batch: 2 emails, 1 drafted, 1 still to draft.");
    expect(screen.getByText("Last queued: 2 emails on 5 Dec.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open drafts" }));
    expect((await browser.tabs.query({})).map((t) => t.url).filter(Boolean).at(-1)).toBe(browser.runtime.getURL("/drafts.html"));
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

  it("asks before resuming after a bounce pause, and can't resume an auth pause without access", async () => {
    const t = await ready({ paused: true, pauseReason: "bounces", idleReason: "paused" });
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Resume sending" }));
    expect(ask).toHaveBeenCalledWith(expect.stringMatching(/checked the bounced addresses/));
    expect(t.calls.map((c) => c.body?.action)).toEqual(["getStatus"]);
    ask.mockRestore();
    cleanup();

    fakeTransport([{ ok: true, data: status({ paused: true, pauseReason: "auth", idleReason: "paused", needsAuthorization: true }) }]);
    render(<App />);
    expect(((await screen.findByRole("button", { name: "Resume sending" })) as HTMLButtonElement).disabled).toBe(true);
  });

  it("links failed and uncertain emails to the Campaign page", async () => {
    await ready({ counts: { queued: 0, scheduled: 0, sending: 0, sent: 3, failed: 1, skipped: 0, uncertain: 2 } });
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/1 failed, 2 to check/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Review on the Campaign page" }));
    expect((await browser.tabs.query({})).map((t) => t.url)).toContain(browser.runtime.getURL("/campaign.html"));
  });
});
