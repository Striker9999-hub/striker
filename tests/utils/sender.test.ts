import { beforeEach, describe, expect, it } from "vitest";
import { TIMEOUTS_MS, UNREADABLE_CHECKLIST, callSender, transport } from "@/utils/sender";
import { SECRET, URL, fakeTransport, status } from "./fakeSender";

const conn = { url: URL, secret: SECRET };
let t: ReturnType<typeof fakeTransport>;

describe("callSender", () => {
  beforeEach(() => {
    t = fakeTransport([]);
  });

  it("POSTs text/plain JSON with the secret in the body only", async () => {
    const r = await callSender(conn, "pushSettings", { dailySends: 3 });
    expect(r.ok).toBe(true);
    expect(t.calls).toHaveLength(1);
    const { url, init, body } = t.calls[0]!;
    expect(url).toBe(URL);
    expect(url).not.toContain(SECRET);
    expect(init).toMatchObject({
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      redirect: "follow",
      credentials: "omit",
    });
    expect(body).toEqual({ secret: SECRET, action: "pushSettings", payload: { dailySends: 3 } });
  });

  it("refuses an invalid connection before any request", async () => {
    for (const bad of [{ url: URL.replace("/exec", "/dev"), secret: SECRET }, { url: URL, secret: "abc" }]) {
      const r = await callSender(bad, "getStatus");
      expect(r).toMatchObject({ ok: false, error: { kind: "invalid_connection" } });
    }
    expect(t.calls).toHaveLength(0);
  });

  it("retries getStatus on network failures (2 s, then 5 s), then succeeds", async () => {
    t = fakeTransport([new TypeError("Failed to fetch"), new TypeError("Failed to fetch"), { ok: true, data: status() }]);
    const r = await callSender(conn, "getStatus");
    expect(r.ok).toBe(true);
    expect(t.calls).toHaveLength(3);
    expect(t.sleeps).toEqual([2000, 5000]);
  });

  it("never retries sendTestEmail", async () => {
    for (const reply of [new TypeError("Failed to fetch"), "hang", { ok: false, error: "busy" }]) {
      t = fakeTransport([reply]);
      const r = await callSender(conn, "sendTestEmail");
      expect(r.ok).toBe(false);
      expect(t.calls).toHaveLength(1);
      expect(t.sleeps).toEqual([]);
    }
  });

  it("tells offline apart from an unreadable Google page with the no-cors probe", async () => {
    const fail = () => new TypeError("Failed to fetch");
    t = fakeTransport([fail(), fail(), fail()], { probe: false });
    expect(await callSender(conn, "getStatus")).toMatchObject({ ok: false, error: { kind: "offline" } });
    expect(t.probes).toEqual([URL]);

    t = fakeTransport([fail(), fail(), fail()], { probe: true });
    const r = await callSender(conn, "getStatus");
    expect(r).toMatchObject({ ok: false, error: { kind: "unreadable", checklist: [...UNREADABLE_CHECKLIST] } });
  });

  it("reports a timeout after the retries", async () => {
    t = fakeTransport(["hang", "hang", "hang"]);
    expect(await callSender(conn, "getStatus")).toMatchObject({ ok: false, error: { kind: "timeout" } });
    expect(t.calls).toHaveLength(3);
  });

  it("gives a test email longer, never retries it, and says it may still have gone out", async () => {
    expect(TIMEOUTS_MS.sendTestEmail).toBeGreaterThanOrEqual(45_000);
    expect(TIMEOUTS_MS.sendTestEmail).toBeLessThanOrEqual(60_000);
    expect(TIMEOUTS_MS.getStatus).toBe(20_000);
    t = fakeTransport(["hang", "hang", "hang"]);
    transport.timeoutMs = { ...(Object.fromEntries(Object.keys(TIMEOUTS_MS).map((k) => [k, 5])) as typeof transport.timeoutMs), sendTestEmail: 60 };
    const started = Date.now();
    const r = await callSender(conn, "sendTestEmail");
    expect(Date.now() - started).toBeGreaterThanOrEqual(50); // its own timeout, not getStatus's
    expect(r).toMatchObject({ ok: false, error: { kind: "timeout" } });
    if (!r.ok) expect(r.error.message).toMatch(/within 60 seconds.*may still have gone out.*check your inbox/i);
    expect(t.calls).toHaveLength(1);
    expect(t.sleeps).toEqual([]);
    const s = await callSender(conn, "getStatus");
    if (!s.ok) expect(s.error.message).toMatch(/within 20 seconds/);
  });

  it("retries busy once after 3 s, without using up a network retry", async () => {
    t = fakeTransport([{ ok: false, error: "busy" }, new TypeError("x"), new TypeError("x"), { ok: true, data: status() }]);
    expect((await callSender(conn, "pushSettings", {})).ok).toBe(true);
    expect(t.sleeps).toEqual([3000, 2000, 5000]);

    t = fakeTransport([{ ok: false, error: "busy" }, { ok: false, error: "busy" }]);
    expect(await callSender(conn, "getStatus")).toMatchObject({ ok: false, error: { kind: "busy" } });
    expect(t.calls).toHaveLength(2);
  });

  it.each([
    ["unauthorized", "unauthorized", /secret doesn't match/],
    ["unknown_action", "needs_update", /older than this extension/],
    ["internal_error", "internal_error", /Show status/],
    ["cap_reached", "cap_reached", /limit is reached/],
    ["test_limit_reached", "test_limit_reached", /3 test emails/],
    ["send_failed", "send_failed", /may or may not have gone out/],
    ["no_owner_email", "no_owner_email", /allow access/],
    ["invalid_settings", "invalid_settings", /didn't accept/],
    ["needs_authorization", "needs_authorization", /Set up \/ repair and allow access/],
    ["something_new", "other", /couldn't do this/],
  ])("maps %s", async (code, kind, message) => {
    t = fakeTransport([{ ok: false, error: code }]);
    const r = await callSender(conn, "sendTestEmail");
    expect(r).toMatchObject({ ok: false, error: { kind } });
    if (!r.ok) expect(r.error.message).toMatch(message);
    // Codes stay out of the message, behind "Details for support".
    if (!r.ok && kind === "other") expect(r.error).toMatchObject({ detail: "something_new" });
    if (!r.ok) expect(r.error.message).not.toContain(code === "unknown_action" ? "unknown_action" : `(${code})`);
  });

  it("treats a readable non-JSON or malformed reply as unreadable", async () => {
    for (const reply of [{ text: "<html>Sign in</html>" }, [1, 2], { data: 1 }, "just a string"]) {
      t = fakeTransport([reply]);
      expect(await callSender(conn, "getStatus")).toMatchObject({ ok: false, error: { kind: "unreadable" } });
    }
  });
});
