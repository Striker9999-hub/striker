// @vitest-environment jsdom
import { appUrl } from "@/utils/appNav";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadNotNowDays } from "@/utils/notNow";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { OptionsApp } from "@/entrypoints/options/OptionsApp";
import { clampSendSettings } from "@/shared/limits";
import { connectSender, loadSender } from "@/utils/connection";
import { geminiTransport } from "@/utils/gemini";
import { loadBudget } from "@/utils/geminiUsage";
import { loadGeminiKey, loadSendSettings, saveGeminiKey, saveSendSettings } from "@/utils/settings";
import { CODE, SECRET, fakeTransport, status } from "../utils/fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
const realGeminiFetch = geminiTransport.fetch;
afterEach(() => {
  cleanup();
  geminiTransport.fetch = realGeminiFetch;
});

async function renderApp() {
  render(<OptionsApp />);
  const daily = await screen.findByLabelText("Emails per day (max)");
  await screen.findByLabelText("API key");
  await openSection("Sending limits");
  return daily;
}

/** Finished sections are one clickable line (collapse rules): open one to work in it. */
async function openSection(title: string) {
  const row = screen.queryByRole("button", { name: title, expanded: false });
  if (row) await userEvent.click(row);
}

describe("OptionsApp", () => {
  it("shows the free-tier privacy notice", async () => {
    await renderApp();
    const notice = screen.getByText(/Free-tier privacy notice/).closest("[role=note]");
    expect(notice?.textContent).toMatch(/free-tier.*improve its products.*people may review it/is);
  });

  it("saves the Gemini key and warns softly on an unexpected format", async () => {
    const user = userEvent.setup();
    await renderApp();
    const input = screen.getByLabelText("API key");
    expect(input).toHaveProperty("type", "password");
    await user.type(input, "not-a-key");
    expect(screen.getByText(/usually start with "AIza"/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save key" }));
    await screen.findByText("Key saved.");
    expect(await loadGeminiKey()).toBe("not-a-key");
    // Saved: the section is back to its one line; it opens again from the row.
    await waitFor(() => expect(screen.getByRole("button", { name: "Gemini API key" }).getAttribute("aria-expanded")).toBe("false"));
    await openSection("Gemini API key");
    await user.click(screen.getByRole("button", { name: "Show key" }));
    expect(input).toHaveProperty("type", "text");
  });

  it("accepts the newer AQ. key format and tests a key without ever showing it", async () => {
    const user = userEvent.setup();
    const key = `AQ.Ab${"q".repeat(48)}`;
    const seen: { url: string; init?: RequestInit }[] = [];
    geminiTransport.fetch = async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ models: [{ name: "models/x" }] }), { status: 200 });
    };
    await renderApp();
    const input = screen.getByLabelText("API key");
    await user.type(input, key);
    expect(screen.queryByText(/usually start with/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Test key" }));
    await screen.findByText("The key works.");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).not.toContain(key);
    expect(input).toHaveProperty("type", "password");
    expect(document.body.textContent).not.toContain(key);
    expect(await loadGeminiKey()).toBe(""); // testing doesn't save
  });

  it("loads an existing key", async () => {
    await saveGeminiKey(`AIza${"k".repeat(35)}`);
    render(<OptionsApp />);
    await waitFor(() => expect(screen.getByLabelText("API key")).toHaveProperty("value", `AIza${"k".repeat(35)}`));
    expect(screen.queryByText(/usually start with/)).toBeNull();
  });

  it("clamps sending settings and explains each adjustment", async () => {
    const user = userEvent.setup();
    const daily = await renderApp();
    await user.clear(daily);
    await user.type(daily, "100");
    const gapMin = screen.getByLabelText("Gap from (minutes)");
    await user.clear(gapMin);
    await user.type(gapMin, "2");
    await user.click(screen.getByLabelText("Fri"));
    await user.click(screen.getByRole("button", { name: "Save sending settings" }));
    await screen.findByText(/Saved in this browser\. Not yet sent to your sender/);
    expect(screen.getByText(/Most emails per day set to 70/)).toBeTruthy();
    expect(screen.getByText(/Gap set to 5–6 minutes \(never under 5\)/)).toBeTruthy();
    expect(daily).toHaveProperty("value", "70");
    const stored = await loadSendSettings();
    expect(stored.dailySends).toBe(70);
    expect(stored.gapRangeMinutes).toEqual([5, 6]);
    expect(stored.sendWindow.days).toEqual([1, 2, 3, 4]);
  });

  it("sets a daily range (min / max) and shows the gentle note above 30 a day", async () => {
    const user = userEvent.setup();
    const max = await renderApp();
    const min = screen.getByLabelText("Emails per day (min)");
    expect(screen.queryByText(/Higher volumes from a personal Gmail can hurt deliverability\. Increase gradually\./)).toBeTruthy(); // default 40
    await user.clear(max);
    await user.type(max, "30");
    expect(screen.queryByText(/Higher volumes from a personal Gmail/)).toBeNull();
    await user.clear(max);
    await user.type(max, "70");
    await user.clear(min);
    await user.type(min, "40");
    expect(screen.getByText("Higher volumes from a personal Gmail can hurt deliverability. Increase gradually.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save sending settings" }));
    await screen.findByText(/Saved in this browser/);
    expect(await loadSendSettings()).toMatchObject({ dailySends: 70, dailySendsMin: 40 });
    // Saved with nothing adjusted: back to its one-line summary.
    await waitFor(() => expect(screen.getByRole("button", { name: "Sending limits" }).getAttribute("aria-expanded")).toBe("false"));
    await openSection("Sending limits");
    expect(within(screen.getByRole("button", { name: "Save sending settings" }).closest("section")!).queryByRole("listitem")).toBeNull();
    // A min above the max is moved down to the max, and said so when it isn't a fixed number; the section stays open to say so.
    await user.clear(min);
    await user.type(min, "75");
    await user.click(screen.getByRole("button", { name: "Save sending settings" }));
    await screen.findByText(/Fewest emails per day set to 70/);
  });

  it("saves the shared daily Gemini budget, clamped", async () => {
    const user = userEvent.setup();
    await renderApp();
    const box = screen.getByLabelText("Requests per day") as HTMLInputElement;
    expect(box.value).toBe("20");
    await user.clear(box);
    await user.type(box, "5000");
    await user.click(screen.getByRole("button", { name: "Save budget" }));
    await screen.findByText("Saved: 1000 requests a day.");
    expect(await loadBudget()).toBe(1000);
    expect(screen.getByText(/Used today: 0 \(research 0, drafting 0, resume 0\)/)).toBeTruthy();
  });

  it("saves the Not now cooldown, clamped to 30–365 days (sender 1.7.0)", async () => {
    const user = userEvent.setup();
    await renderApp();
    const box = (await screen.findByLabelText(/Days before contacting again/)) as HTMLInputElement;
    expect(box.value).toBe("90");
    await user.clear(box);
    await user.type(box, "7");
    await user.click(within(box.closest("section")!).getByRole("button", { name: "Save" }));
    await screen.findByText("Saved: 30 days.");
    expect(box.value).toBe("30");
    expect(await loadNotNowDays()).toBe(30);
  });

  it("shows Saturday and Sunday as disabled with the FR29 note", async () => {
    const user = userEvent.setup();
    await renderApp();
    for (const name of ["Sat", "Sun"]) {
      const box = screen.getByLabelText(name) as HTMLInputElement;
      expect(box.disabled).toBe(true);
      expect(box.checked).toBe(false);
      expect(box.getAttribute("aria-describedby")).toBeTruthy();
      await user.click(box);
      expect(box.checked).toBe(false);
    }
    expect(screen.getByText("Weekends are kept for warm weekend notes (coming soon). Emails send Mon–Fri.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save sending settings" }));
    await screen.findByText(/Saved in this browser/);
    expect((await loadSendSettings()).sendWindow.days).toEqual([1, 2, 3, 4, 5]);
  });

  it("saves a stricter window without notes", async () => {
    const user = userEvent.setup();
    const daily = await renderApp();
    await user.clear(daily);
    await user.type(daily, "15");
    const start = screen.getByLabelText("Start");
    await user.clear(start);
    await user.type(start, "10:00");
    await user.selectOptions(screen.getByLabelText("Time zone for unknown locations"), "America/Chicago");
    await user.click(screen.getByRole("button", { name: "Save sending settings" }));
    await screen.findByText(/Saved in this browser\. Not yet sent to your sender/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Sending limits" }).getAttribute("aria-expanded")).toBe("false"));
    expect(screen.getByRole("button", { name: "Sending limits" }).closest(".section-head")!.textContent).toContain("15");
    const stored = await loadSendSettings();
    expect(stored).toMatchObject({ dailySends: 15, sendWindow: { start: "10:00", fallbackTimeZone: "America/Chicago" } });
  });

  it("deletes all data only after confirmation", async () => {
    const user = userEvent.setup();
    await saveGeminiKey("AIza-something");
    await renderApp();
    await user.click(screen.getByRole("button", { name: "Delete all data…" }));
    const dialog = screen.getByRole("dialog", { name: "Delete all Striker data in this browser?" });
    expect(within(dialog).getByRole("button", { name: "Delete everything" }).className).toContain("danger");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(await loadGeminiKey()).toBe("AIza-something");
    await user.click(screen.getByRole("button", { name: "Delete all data…" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete everything" }));
    await screen.findByText(/All Striker data in this browser was deleted/);
    expect(await browser.storage.local.get(null)).toEqual({});
  });
});

describe("OptionsApp: connection (M3)", () => {
  async function connected(sheet = status()) {
    fakeTransport([{ ok: true, data: sheet }]);
    await connectSender({ code: CODE });
  }

  it("connects with a code, shows masked details and never the secret", async () => {
    const user = userEvent.setup();
    const t = fakeTransport([{ ok: false, error: "unauthorized" }, { ok: true, data: status() }]);
    render(<OptionsApp />);
    const input = await screen.findByLabelText("Connection code");
    expect(input).toHaveProperty("type", "password");
    expect(screen.getByText(/Lost the code\?/)).toBeTruthy();

    await user.type(input, "striker1.garbage");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't a Striker connection code/);
    expect(t.calls).toHaveLength(0);

    await user.clear(input);
    await user.type(input, CODE);
    await user.click(screen.getByRole("button", { name: "Connect" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/secret doesn't match/);
    expect(await loadSender()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Connect" }));
    await screen.findByText("Connected to your sender (version 1.1.1).");
    expect(screen.getByText("AKfy…cdef")).toBeTruthy();
    expect(screen.getByText("••••••••cdef")).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(screen.getByText("Nothing to send.")).toBeTruthy();
  });

  it("shows the checklist when Google answers with a page it can't read", async () => {
    const user = userEvent.setup();
    const fail = () => new TypeError("Failed to fetch");
    fakeTransport([fail(), fail(), fail()], { probe: true });
    render(<OptionsApp />);
    await user.type(await screen.findByLabelText("Connection code"), CODE);
    await user.click(screen.getByRole("button", { name: "Connect" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Google answered, but not with your sender's reply/);
    expect(alert.querySelectorAll("li")).toHaveLength(3);
  });

  it("offers URL and secret as separate fields", async () => {
    const user = userEvent.setup();
    const t = fakeTransport([{ ok: true, data: status() }]);
    render(<OptionsApp />);
    await screen.findByLabelText("Connection code");
    await user.click(screen.getByRole("button", { name: "Enter URL and secret separately" }));
    await user.type(screen.getByLabelText("Web app URL"), "https://script.google.com/macros/s/AKfycbTestDeployment0123456789abcdef/exec");
    await user.type(screen.getByLabelText("Secret"), SECRET);
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await screen.findByText(/Connected to your sender/);
    expect(t.calls[0]!.body).toMatchObject({ secret: SECRET, action: "getStatus" });
  });

  it("pushes on save and keeps what the Sheet stored", async () => {
    const user = userEvent.setup();
    await connected();
    const t = fakeTransport([
      { ok: true, data: status() },
      { ok: true, data: { settings: clampSendSettings({ dailySends: 12, gapRangeMinutes: [6, 9] }) } },
    ]);
    render(<OptionsApp />);
    await screen.findByText("AKfy…cdef");
    await openSection("Sending limits");
    const daily = screen.getByLabelText("Emails per day (max)");
    await user.clear(daily);
    await user.type(daily, "12");
    await user.click(screen.getByRole("button", { name: "Save sending settings" }));
    await screen.findByText("Saved and sent to your sender.");
    expect(t.calls[1]!.body).toMatchObject({ action: "pushSettings", payload: { dailySends: 12 } });
    expect(await loadSendSettings()).toMatchObject({ dailySends: 12, gapRangeMinutes: [6, 9] });
    expect(screen.getByText(/Gap set to 6–9 minutes/)).toBeTruthy();
  });

  it("saves locally and says so when the push fails", async () => {
    const user = userEvent.setup();
    await connected();
    fakeTransport([{ ok: true, data: status() }, { ok: false, error: "unauthorized" }]);
    render(<OptionsApp />);
    await screen.findByText("AKfy…cdef");
    await openSection("Sending limits");
    const daily = screen.getByLabelText("Emails per day (max)");
    await user.clear(daily);
    await user.type(daily, "20");
    await user.click(screen.getByRole("button", { name: "Save sending settings" }));
    await screen.findByText("Saved in this browser, but not sent to your sender.");
    expect(screen.getByRole("alert").textContent).toMatch(/secret doesn't match/);
    expect((await loadSendSettings()).dailySends).toBe(20);
  });

  it("asks when the Sheet differs, and never overwrites silently", async () => {
    const user = userEvent.setup();
    const sheet = clampSendSettings({ dailySends: 10, sendWindow: { start: "10:00" } });
    await connected(status({ settings: sheet }));
    let t = fakeTransport([{ ok: true, data: status({ settings: sheet }) }]);
    render(<OptionsApp />);
    const prompt = await screen.findByRole("group", { name: "Settings differ" });
    expect(prompt.textContent).toMatch(/Sheet: 10\/day.*10:00–17:00/);
    expect(prompt.textContent).toMatch(/This browser: 40\/day/);
    expect(t.calls).toHaveLength(1); // only getStatus: nothing pushed yet
    // Saving the form is blocked until the user picks which settings to keep.
    expect(screen.getByRole("button", { name: "Save sending settings" })).toHaveProperty("disabled", true);
    expect(screen.getByText(/First choose which settings to keep/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Use the Sheet's values" }));
    await screen.findByText("Using your Sheet's values.");
    expect(await loadSendSettings()).toEqual(sheet);
    expect(screen.queryByRole("group", { name: "Settings differ" })).toBeNull();
    expect(screen.getByLabelText("Emails per day (max)")).toHaveProperty("value", "10");
    cleanup();

    await saveSendSettings(clampSendSettings({ dailySends: 25 }));
    t = fakeTransport([{ ok: true, data: status({ settings: sheet }) }, { ok: true, data: { settings: clampSendSettings({ dailySends: 25 }) } }]);
    render(<OptionsApp />);
    await screen.findByRole("group", { name: "Settings differ" });
    await user.click(screen.getByRole("button", { name: "Overwrite with these" }));
    await screen.findByText("Saved and sent to your sender.");
    expect(t.calls[1]!.body).toMatchObject({ action: "pushSettings", payload: { dailySends: 25 } });
    expect(screen.queryByRole("group", { name: "Settings differ" })).toBeNull();
  });

  it("tells the user to allow access when a scope is missing", async () => {
    await connected(status({ needsAuthorization: true }));
    fakeTransport([{ ok: true, data: status({ needsAuthorization: true }) }]);
    render(<OptionsApp />);
    expect((await screen.findByText(/Google access is incomplete/)).textContent).toMatch(/Set up \/ repair/);
  });

  it("flags an older sender", async () => {
    const old = status();
    delete (old as Partial<typeof old>).version;
    await connected(old);
    fakeTransport([{ ok: true, data: old }]);
    render(<OptionsApp />);
    expect((await screen.findByText(/Update your sender:/)).closest("[role=note]")?.textContent).toMatch(/older than this extension.*New version/);
  });

  it("offers a newer sender as an update with its steps, without a version-number warning", async () => {
    await connected(status({ version: "1.8.0" }));
    fakeTransport([{ ok: true, data: status({ version: "1.8.0" }) }]);
    render(<OptionsApp />);
    const note = await screen.findByRole("note", { name: "Sender update" });
    expect(note.textContent).toContain("A sender update is ready. It adds a daily range up to 70 emails, waiting out Google's daily limit instead of pausing, sending yourself a test of any email in Review, sending without the opt-out line, saving an edited email without its opt-out line, warm weekend notes, one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings.");
    // 1.8.0 can't update itself: the steps by hand, no Update button.
    expect(within(note).getByText("Update by hand")).toBeTruthy();
    expect(note.textContent).toMatch(/You have 1.8.0; the new one is 1.18.0/);
    expect(within(note).queryByRole("button", { name: "Update sender" })).toBeNull();
  });

  it("shows the Sheet's name with Open and Rename, renames through the sender, and picks up a rename done in Sheets (1.16.0)", async () => {
    const user = userEvent.setup();
    const url = "https://docs.google.com/spreadsheets/d/1abc/edit";
    await connected(status({ version: "1.16.0", sheetName: "Copy of Striker", sheetUrl: url }));
    const t = fakeTransport([
      { ok: true, data: status({ version: "1.16.0", sheetName: "Copy of Striker", sheetUrl: url }) },
      { ok: true, data: { renamed: true, name: "Striker – Sales", url } },
      { ok: true, data: status({ version: "1.16.0", sheetName: "Striker – Sales", sheetUrl: url }) },
      { ok: true, data: status({ version: "1.16.0", sheetName: "Renamed in Sheets", sheetUrl: url }) },
    ]);
    render(<OptionsApp />);
    await screen.findByText("AKfy…cdef");
    await openSection("Your sender");
    expect((await screen.findByRole("link", { name: "Open" })).getAttribute("href")).toBe(url);
    await user.click(screen.getByRole("button", { name: "Rename" }));
    const form = screen.getByRole("form", { name: "Rename your Sheet" });
    const input = within(form).getByLabelText("Sheet name");
    await user.clear(input);
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(within(form).getByRole("alert").textContent).toBe("Enter a name.");
    await user.type(input, "  Striker –  Sales ");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect((await screen.findAllByText("Striker – Sales")).length).toBeGreaterThan(0);
    expect(t.calls[1]!.body).toMatchObject({ action: "renameSheet", payload: { name: "Striker – Sales", always: true } });
    await user.click(screen.getByRole("button", { name: "Test connection" }));
    expect((await screen.findAllByText("Renamed in Sheets")).length).toBeGreaterThan(0);
  });

  it("offers Undo update after a one-click update, after a confirm (M11)", async () => {
    const user = userEvent.setup();
    await connected(status({ version: "1.15.1", undoVersion: "1.14.0" }));
    const t = fakeTransport([
      { ok: true, data: status({ version: "1.15.1", undoVersion: "1.14.0" }) },
      { ok: true, data: { restored: "1.14.0" } },
      { ok: true, data: status({ version: "1.14.0", undoVersion: null }) },
    ]);
    render(<OptionsApp />);
    await screen.findByText("AKfy…cdef");
    await openSection("Your sender");
    await user.click(await screen.findByRole("button", { name: "Undo update (back to 1.14.0)" }));
    const dialog = screen.getByRole("dialog", { name: "Go back to sender 1.14.0?" });
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus"]);
    await user.click(within(dialog).getByRole("button", { name: "Undo update (back to 1.14.0)" }));
    expect(await screen.findByText("Back to sender 1.14.0.")).toBeTruthy();
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus", "undoSenderUpdate", "getStatus"]);
  });

  it("disconnects from this browser only, after confirmation", async () => {
    const user = userEvent.setup();
    await connected();
    fakeTransport([{ ok: true, data: status() }]);
    render(<OptionsApp />);
    await screen.findByText("AKfy…cdef");
    await openSection("Your sender");
    await user.click(await screen.findByRole("button", { name: "Disconnect…" }));
    const dialog = screen.getByRole("dialog", { name: "Disconnect this browser?" });
    expect(within(dialog).getByText(/Your Sheet keeps sending what is already queued/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(await loadSender()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Disconnect…" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Disconnect" }));
    await screen.findByLabelText("Connection code");
    expect(await loadSender()).toBeNull();
  });

  it("can replace the connection code and cancel replacing", async () => {
    const user = userEvent.setup();
    await connected();
    fakeTransport([{ ok: true, data: status() }]);
    render(<OptionsApp />);
    await screen.findByText("AKfy…cdef");
    await openSection("Your sender");
    await user.click(await screen.findByRole("button", { name: "Replace connection code" }));
    expect(screen.getByLabelText("Connection code")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("AKfy…cdef")).toBeTruthy();
  });
});

describe("OptionsApp: setup banner", () => {
  it("links to the setup guide until setup is complete", async () => {
    const user = userEvent.setup();
    render(<OptionsApp />);
    await user.click(await screen.findByRole("button", { name: "Open the setup guide" }));
    expect((await browser.tabs.query({})).map((t) => t.url).filter(Boolean)).toEqual([appUrl("/setup")]);
    cleanup();
    const { loadSetupProgress, markSetupComplete } = await import("@/utils/setup");
    await markSetupComplete(await loadSetupProgress());
    render(<OptionsApp />);
    await screen.findByLabelText("Emails per day (max)");
    expect(screen.queryByRole("button", { name: "Open the setup guide" })).toBeNull();
  });
});

describe("OptionsApp: pause alerts (M7 C12)", () => {
  it("turns the sender's pause alert email off and on, sending only alertEmail", async () => {
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: status({ version: "1.4.0", alertEmail: true }) }]);
    const user = userEvent.setup();
    render(<OptionsApp />);
    const box = (await screen.findByLabelText("Email me when the sender pauses itself")) as HTMLInputElement;
    expect(box.checked).toBe(true);
    t.replies.push({ ok: true, data: { settings: clampSendSettings(), alertEmail: false } });
    await user.click(box);
    expect(await screen.findByText("Pause alerts are off.")).toBeTruthy();
    expect(box.checked).toBe(false);
    expect(t.calls.at(-1)?.body).toMatchObject({ action: "pushSettings", payload: { alertEmail: false } });
    expect(Object.keys(t.calls.at(-1)?.body?.payload as object)).toEqual(["alertEmail"]);
  });

  it("asks to update an older sender", async () => {
    await connectSender({ code: CODE });
    fakeTransport([{ ok: true, data: status({ version: "1.3.0" }) }]);
    render(<OptionsApp />);
    expect(await screen.findByText("Pause alerts: needs the latest sender.")).toBeTruthy();
  });
});
