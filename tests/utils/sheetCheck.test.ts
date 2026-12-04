import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { connectSender } from "@/utils/connection";
import { checkAgainstSheet } from "@/utils/sheetCheck";
import { CODE, SECRET, URL, fakeTransport } from "./fakeSender";

beforeEach(async () => {
  fakeBrowser.reset();
  fakeTransport([]);
});

const emails = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `p${i + from}@acme.com`);
const ok = (matches: unknown[] = []) => ({ ok: true, data: { matches } });

describe("checkAgainstSheet", () => {
  it("says so when no sender is connected, without any request", async () => {
    const t = fakeTransport([]);
    const r = await checkAgainstSheet(emails(3));
    expect(r).toMatchObject({ state: "never", notConnected: true, total: 3 });
    expect(t.calls).toHaveLength(0);
  });

  it("sends batches of 500, one after another, only to the user's own sender", async () => {
    await connectSender({ code: CODE });
    const t = fakeTransport([ok([{ email: "p3@acme.com", prior: "sent", at: "2026-12-01T10:00:00Z" }]), ok(), ok([{ email: "p1100@acme.com", excluded: true }])]);
    const progress: [number, number][] = [];
    const r = await checkAgainstSheet([...emails(1200), "p3@acme.com"], (c, total) => progress.push([c, total]));
    expect(t.calls.map((c) => [c.url, c.body!.action, (c.body!.payload as { emails: string[] }).emails.length])).toEqual([
      [URL, "checkContacts", 500],
      [URL, "checkContacts", 500],
      [URL, "checkContacts", 200],
    ]);
    expect(t.calls[0]!.body!.secret).toBe(SECRET);
    expect(progress).toEqual([
      [500, 1200],
      [1000, 1200],
      [1200, 1200],
    ]);
    expect(r.state).toBe("done");
    expect(r.checked.size).toBe(1200);
    expect([...r.matches]).toEqual([
      ["p3@acme.com", { prior: "sent", at: "2026-12-01T10:00:00Z" }],
      ["p1100@acme.com", { excluded: true }],
    ]);
  });

  it("keeps answered batches when a later one fails", async () => {
    await connectSender({ code: CODE });
    fakeTransport([ok([{ email: "p1@acme.com", prior: "queued" }]), { ok: false, error: "internal_error" }]);
    const r = await checkAgainstSheet(emails(800));
    expect(r).toMatchObject({ state: "partial", total: 800, error: { kind: "internal_error" } });
    expect(r.checked.size).toBe(500);
    expect(r.matches.get("p1@acme.com")).toEqual({ prior: "queued" });
  });

  it("reports an older sender as unsupported", async () => {
    await connectSender({ code: CODE });
    fakeTransport([{ ok: false, error: "unknown_action" }]);
    const r = await checkAgainstSheet(emails(2));
    expect(r).toMatchObject({ state: "unsupported", error: { kind: "needs_update" } });
    expect(r.checked.size).toBe(0);
  });

  it("is 'never' when the first batch fails, and ignores answers it didn't ask for", async () => {
    await connectSender({ code: CODE });
    fakeTransport([new TypeError("Failed to fetch"), new TypeError("Failed to fetch"), new TypeError("Failed to fetch")], { probe: false });
    expect(await checkAgainstSheet(emails(2))).toMatchObject({ state: "never", error: { kind: "offline" } });

    fakeTransport([ok([{ email: "stranger@else.com", excluded: true }, { email: "p0@acme.com", prior: "bogus" }, { email: "p1@acme.com", excluded: "yes" }])]);
    const r = await checkAgainstSheet(emails(2));
    expect(r.state).toBe("done");
    expect(r.matches.size).toBe(0);
  });
});
