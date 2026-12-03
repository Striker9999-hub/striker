import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { clampSendSettings } from "@/shared/limits";
import {
  checkSender,
  connectSender,
  connectionFromInput,
  describeSettings,
  isSenderVersionSupported,
  loadSender,
  maskDeploymentId,
  maskSecret,
  senderItem,
  settingsDiffer,
} from "@/utils/connection";
import { deleteAllLocalData } from "@/utils/settings";
import { CODE, SECRET, URL, fakeTransport, status } from "./fakeSender";

beforeEach(() => fakeBrowser.reset());

describe("connection", () => {
  it("connects with a code only after getStatus succeeds", async () => {
    fakeTransport([{ ok: false, error: "unauthorized" }]);
    expect(await connectSender({ code: CODE })).toMatchObject({ ok: false, error: { kind: "unauthorized" } });
    expect(await loadSender()).toBeNull();

    const t = fakeTransport([{ ok: true, data: status() }]);
    const now = new Date("2026-12-03T10:00:00Z");
    const r = await connectSender({ code: `  ${CODE} ` }, now);
    expect(r).toMatchObject({ ok: true, data: { versionOk: true } });
    expect(t.calls[0]!.body).toEqual({ secret: SECRET, action: "getStatus" });
    expect(await loadSender()).toEqual({
      url: URL,
      secret: SECRET,
      connectedAt: now.toISOString(),
      lastCheck: { at: now.toISOString(), ok: true, version: "1.1.0" },
    });
    expect(await browser.storage.sync.get(null)).toEqual({});
  });

  it("refuses a malformed code without any request", async () => {
    const t = fakeTransport([]);
    expect(await connectSender({ code: "striker1.nope" })).toMatchObject({ ok: false, error: { kind: "invalid_connection" } });
    expect(t.calls).toHaveLength(0);
  });

  it("supports the two-field fallback with its own messages", async () => {
    expect(connectionFromInput({ url: ` ${URL} `, secret: ` ${SECRET}\n` })).toEqual({ url: URL, secret: SECRET });
    expect(connectionFromInput({ url: URL.replace("/exec", "/dev"), secret: SECRET })).toMatchObject({ message: /ends in \/exec/ });
    expect(connectionFromInput({ url: URL, secret: SECRET.toUpperCase() })).toMatchObject({ message: /64 characters/ });
  });

  it("connects to an older sender but flags it", async () => {
    const old = status();
    delete (old as Partial<typeof old>).version;
    fakeTransport([{ ok: true, data: old }]);
    expect(await connectSender({ code: CODE })).toMatchObject({ ok: true, data: { versionOk: false } });
    expect((await loadSender())?.lastCheck).not.toHaveProperty("version");
  });

  it("records each check, keeping the last known version on failure", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    fakeTransport([new TypeError("x"), new TypeError("x"), new TypeError("x")], { probe: false });
    const r = await checkSender(new Date("2026-12-04T00:00:00Z"));
    expect(r).toMatchObject({ ok: false, error: { kind: "offline" } });
    expect((await loadSender())?.lastCheck).toEqual({ at: "2026-12-04T00:00:00.000Z", ok: false, version: "1.1.0" });
  });

  it("ignores a tampered store and is cleared by delete-all", async () => {
    await senderItem.setValue({ url: "https://evil.example/exec", secret: SECRET, connectedAt: "" });
    expect(await loadSender()).toBeNull();
    expect(await checkSender()).toBeNull();
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    await deleteAllLocalData();
    expect(await loadSender()).toBeNull();
  });

  it.each([
    ["1.1.0", true],
    ["1.2.0", true],
    ["1.10.0", true],
    ["2.0.0", true],
    ["1.0.9", false],
    ["0.9.0", false],
    [undefined, false],
    ["1.1", false],
    ["v1.1.0", false],
  ])("isSenderVersionSupported(%s) = %s", (v, ok) => {
    expect(isSenderVersionSupported(v)).toBe(ok);
  });

  it("masks the deployment id and the secret", () => {
    expect(maskDeploymentId(URL)).toBe("AKfy…cdef");
    expect(maskDeploymentId("https://script.google.com/a/macros/example.com/s/AKfycbXYZ0123456789abcdefgh/exec")).toBe("AKfy…efgh");
    expect(maskSecret(SECRET)).toBe("••••••••cdef");
  });

  it("compares settings after clamping and describes them", () => {
    const a = clampSendSettings();
    expect(settingsDiffer(a, clampSendSettings({ dailySends: 40 }))).toBe(false);
    expect(settingsDiffer(a, clampSendSettings({ dailySends: 10 }))).toBe(true);
    expect(describeSettings(clampSendSettings({ dailySends: 10, sendWindow: { days: [1, 3], fallbackTimeZone: "Asia/Tokyo" } }))).toBe(
      "10/day, gap 5–6 min, Mon, Wed 09:00–17:00, Asia/Tokyo",
    );
  });
});
