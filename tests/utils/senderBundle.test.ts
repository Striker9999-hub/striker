import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildGas } from "@/scripts/build-gas.mjs";
import { bundleDigestInput } from "@/shared/setupHandoff";
import { LATEST_SENDER_VERSION } from "@/utils/connection";
import { SENDER_BUNDLE_SHA256, installSenderUpdate, loadSenderBundle, undoSenderUpdate } from "@/utils/senderBundle";

const root = resolve(__dirname, "../..");
const shipped = (name: string) => readFileSync(resolve(root, "public/sender", name), "utf8");

describe("the sender shipped for one-click updates (M11)", () => {
  it("is the sender built from apps-script/src, with its manifest (run npm run build:gas)", async () => {
    expect(shipped("sender-code.txt")).toBe(await buildGas());
    expect(shipped("appsscript.json")).toBe(readFileSync(resolve(root, "apps-script/appsscript.json"), "utf8"));
    expect(shipped("sender-code.txt")).toContain(`var SENDER_VERSION = "${LATEST_SENDER_VERSION}";`);
  });

  it("has the pinned SHA-256", () => {
    const hash = createHash("sha256").update(bundleDigestInput(shipped("sender-code.txt"), shipped("appsscript.json")), "utf8").digest("hex");
    expect(SENDER_BUNDLE_SHA256).toBe(hash);
  });

  it("loads only when the files match the pinned hash", async () => {
    const read = async (p: string) => shipped(p.split("/").pop()!);
    expect(await loadSenderBundle(read)).toMatchObject({ version: LATEST_SENDER_VERSION, sha256: SENDER_BUNDLE_SHA256 });
    const tampered = async (p: string) => (p.endsWith(".txt") ? `${shipped("sender-code.txt")}\n// extra` : shipped("appsscript.json"));
    expect(await loadSenderBundle(tampered)).toBeNull();
    expect(await loadSenderBundle(async () => Promise.reject(new Error("missing")))).toBeNull();
  });
});

describe("installing and undoing an update (M11)", () => {
  const read = async (p: string) => shipped(p.split("/").pop()!);

  it("sends the shipped bundle with its hash, once, and never retries", async () => {
    const { fakeTransport, CODE } = await import("./fakeSender");
    const { parseConnectionCode } = await import("@/shared/connection");
    const t = fakeTransport([{ ok: true, data: { from: "1.14.0", to: LATEST_SENDER_VERSION } }]);
    const r = await installSenderUpdate(parseConnectionCode(CODE)!, read);
    expect(r).toEqual({ ok: true, data: { from: "1.14.0", to: LATEST_SENDER_VERSION } });
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.body).toMatchObject({
      action: "updateSender",
      payload: { code: shipped("sender-code.txt"), manifest: shipped("appsscript.json"), sha256: SENDER_BUNDLE_SHA256, version: LATEST_SENDER_VERSION },
    });
  });

  it("refuses without calling the sender when the shipped files don't match", async () => {
    const { fakeTransport, CODE } = await import("./fakeSender");
    const { parseConnectionCode } = await import("@/shared/connection");
    const t = fakeTransport([]);
    const r = await installSenderUpdate(parseConnectionCode(CODE)!, async () => "tampered");
    expect(r).toMatchObject({ ok: false, error: { kind: "update_refused", message: expect.stringContaining("safety check") } });
    expect(t.calls).toHaveLength(0);
  });

  it.each([
    ["not_enabled", /Google Apps Script API setting/],
    ["hash_mismatch", /safety check/],
    ["downgrade", /newer than this extension/],
    ["busy", /busy/],
  ])("says what to do when the sender answers %s", async (code, words) => {
    const { fakeTransport, CODE } = await import("./fakeSender");
    const { parseConnectionCode } = await import("@/shared/connection");
    fakeTransport([{ ok: false, error: code }]);
    const r = await installSenderUpdate(parseConnectionCode(CODE)!, read);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.message).toMatch(words);
  });

  it("undoes through undoSenderUpdate", async () => {
    const { fakeTransport, CODE } = await import("./fakeSender");
    const { parseConnectionCode } = await import("@/shared/connection");
    const t = fakeTransport([{ ok: true, data: { restored: "1.14.0" } }]);
    expect(await undoSenderUpdate(parseConnectionCode(CODE)!)).toEqual({ ok: true, data: { restored: "1.14.0" } });
    expect(t.calls[0]!.body).toMatchObject({ action: "undoSenderUpdate" });
  });
});
