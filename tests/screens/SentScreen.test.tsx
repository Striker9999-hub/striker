// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { filterSent, RepliesScreen, repliedContacts, SentScreen } from "@/screens/SentScreen";
import { outcomeMap } from "@/utils/campaign";
import { connectSender } from "@/utils/connection";
import { loadContactNotes } from "@/utils/contactNotes";
import { CODE, fakeTransport, status } from "../utils/fakeSender";
import { row } from "../helpers/queueRows";

const NOW = new Date("2026-12-09T12:00:00.000Z");
const ITEMS = [
  row({ id: "a", to: "ana@acme.co", subject: "Kafka at Acme", status: "sent", sentAt: "2026-12-09T09:00:00.000Z" }),
  row({ id: "b", to: "bo@beta.io", subject: "Beta's new API", status: "sent", sentAt: "2026-12-05T09:00:00.000Z" }),
  row({ id: "c", to: "cy@gamma.dev", subject: "Gamma", status: "queued" }),
  row({ id: "o", campaignId: "old", to: "ol@old.co", subject: "Old one", status: "sent", sentAt: "2026-10-01T09:00:00.000Z", approvedAt: "2026-10-01T01:00:00.000Z" }),
];

beforeEach(async () => {
  fakeBrowser.reset();
  fakeTransport([]);
  await connectSender({ code: CODE });
});
afterEach(cleanup);

describe("filterSent and repliedContacts", () => {
  it("filters by campaign, date and search, newest first", () => {
    const any = { campaign: "", range: "any" as const, query: "" };
    expect(filterSent(ITEMS, any, NOW).map((i) => i.id)).toEqual(["a", "b", "o"]);
    expect(filterSent(ITEMS, { ...any, campaign: "old" }, NOW).map((i) => i.id)).toEqual(["o"]);
    expect(filterSent(ITEMS, { ...any, range: "7d" }, NOW).map((i) => i.id)).toEqual(["a", "b"]);
    expect(filterSent(ITEMS, { ...any, range: "today" }, NOW).map((i) => i.id)).toEqual(["a"]);
    expect(filterSent(ITEMS, { ...any, query: "API" }, NOW).map((i) => i.id)).toEqual(["b"]);
    expect(filterSent(ITEMS, { ...any, query: "ACME" }, NOW).map((i) => i.id)).toEqual(["a"]);
  });

  it("lists each person marked with any reply outcome once", () => {
    const map = outcomeMap([
      { to: "bo@beta.io", outcomes: ["interview", "positive", "replied"], at: "" },
      { to: "ol@old.co", outcomes: ["bounced"], at: "" },
    ]);
    expect(repliedContacts(ITEMS, map).map((i) => i.to)).toEqual(["bo@beta.io"]);
  });
});

describe("Sent page", () => {
  it("searches, opens the exact email and marks Replied", async () => {
    const t = fakeTransport([
      { ok: true, data: status({ version: "1.11.0" }) },
      { ok: true, data: { items: ITEMS, outcomes: [] } },
      { ok: true, data: { ...ITEMS[0], body: "Hi Ana,\n\nThe whole email." } },
      { ok: true, data: { outcomes: { to: "ana@acme.co", outcomes: ["replied"], at: "" }, excluded: [], skipped: 0 } },
    ]);
    render(<SentScreen now={NOW} />);
    const list = await screen.findByRole("list", { name: "Sent emails" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("status").textContent).toBe("3 sent");

    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), { target: { value: "acme" } });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getAllByRole("status")[0]!.textContent).toBe("1 of 3 sent");

    fireEvent.click(screen.getByRole("button", { name: /ana@acme.co/ }));
    expect(await screen.findByText(/The whole email\./)).toBeTruthy();
    expect(t.calls[2]!.body).toMatchObject({ action: "getQueueItem", payload: { id: "a" } });

    const marks = screen.getByRole("group", { name: "Mark ana@acme.co" });
    expect(within(marks).getAllByRole("button").map((b) => b.textContent)).toEqual(["Replied", "Bounced", "Not now", "Opted out"]);
    fireEvent.click(within(marks).getByRole("button", { name: "Replied" }));
    expect(await screen.findByText("Marked Replied for ana@acme.co.")).toBeTruthy();
    expect(t.calls[3]!.body).toMatchObject({ action: "recordOutcome", payload: { to: "ana@acme.co", outcome: "replied", action: "add" } });
    expect(within(marks).getByRole("button", { name: "✓ Replied" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("asks before Opted out", async () => {
    const t = fakeTransport([
      { ok: true, data: status({ version: "1.11.0" }) },
      { ok: true, data: { items: ITEMS, outcomes: [] } },
    ]);
    render(<SentScreen now={NOW} />);
    const marks = await screen.findByRole("group", { name: "Mark bo@beta.io" });
    fireEvent.click(within(marks).getByRole("button", { name: "Opted out" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(t.calls).toHaveLength(2);
  });
});

describe("Replies page", () => {
  it("marks an outcome and keeps a note per contact", async () => {
    fakeTransport([
      { ok: true, data: status({ version: "1.11.0" }) },
      { ok: true, data: { items: ITEMS, outcomes: [{ to: "bo@beta.io", outcomes: ["replied"], at: "" }] } },
      { ok: true, data: { outcomes: { to: "bo@beta.io", outcomes: ["interview", "positive", "replied"], at: "" }, excluded: [], skipped: 0 } },
    ]);
    render(<RepliesScreen />);
    const list = await screen.findByRole("list", { name: "Replies" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    const marks = screen.getByRole("group", { name: "Mark bo@beta.io" });
    expect(within(marks).getAllByRole("button").map((b) => b.textContent)).toEqual(["Interview", "Positive", "Not now", "Opted out"]);
    fireEvent.click(within(marks).getByRole("button", { name: "Interview" }));
    expect(await screen.findByText("Marked Interview for bo@beta.io.")).toBeTruthy();
    expect(within(marks).getByRole("button", { name: "✓ Positive" })).toBeTruthy();

    const note = screen.getByRole("textbox", { name: "Note" });
    fireEvent.change(note, { target: { value: "Call Tuesday" } });
    fireEvent.blur(note);
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect((await loadContactNotes())["bo@beta.io"]?.text).toBe("Call Tuesday");
  });

  it("explains how replies get here when none are marked", async () => {
    fakeTransport([
      { ok: true, data: status({ version: "1.11.0" }) },
      { ok: true, data: { items: ITEMS, outcomes: [] } },
    ]);
    render(<RepliesScreen />);
    expect(await screen.findByText("No replies marked yet")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Sent" }).getAttribute("href")).toBe("#/sent");
  });
});
