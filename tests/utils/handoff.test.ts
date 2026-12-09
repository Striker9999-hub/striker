import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { HANDOFF_TYPE, isHandoffMessage } from "@/shared/setupHandoff";
import { appUrl } from "@/utils/appNav";
import { WIZARD_PING, isFromAppsScript, loadPendingConnection, pendingConnectionItem, receiveHandoff } from "@/utils/handoff";
import { CODE } from "./fakeSender";

const DIALOG = { url: "https://n-abc123-0lu-script.googleusercontent.com/userCodeAppPanel" };
const message = (over: Record<string, unknown> = {}) => ({ type: HANDOFF_TYPE, code: CODE, sheetName: "My Striker Sheet", ...over });
const tabs = async () => (await browser.tabs.query({})).map((t) => t.url).filter(Boolean);

beforeEach(() => fakeBrowser.reset());

describe("connection code handed over by the Set up dialog (M11)", () => {
  it("keeps it unsaved for confirmation and opens the wizard", async () => {
    const now = new Date("2026-12-09T10:00:00Z");
    expect(await receiveHandoff(message({ code: `  ${CODE} ` }), DIALOG, now)).toEqual({ ok: true });
    expect(await pendingConnectionItem.getValue()).toEqual({ code: CODE, sheetName: "My Striker Sheet", receivedAt: now.toISOString() });
    expect(await tabs()).toEqual([appUrl("/setup")]);
    expect(await loadPendingConnection(new Date(now.getTime() + 29 * 60_000))).not.toBeNull();
    expect(await loadPendingConnection(new Date(now.getTime() + 31 * 60_000))).toBeNull();
    expect(await pendingConnectionItem.getValue()).toBeNull();
  });

  it("doesn't open a second tab when the wizard is already open", async () => {
    browser.runtime.onMessage.addListener((m: unknown, _s: unknown, sendResponse: (r: boolean) => void) => {
      if ((m as { type?: string }).type !== WIZARD_PING) return undefined;
      sendResponse(true);
      return true; // the extension test double resolves with the return value
    });
    expect(await receiveHandoff(message(), DIALOG)).toEqual({ ok: true });
    expect(await tabs()).toEqual([]);
  });

  it.each([
    ["another site", { url: "https://evil.example/page" }, message()],
    ["plain http", { url: "http://x.googleusercontent.com/" }, message()],
    ["a look-alike host", { url: "https://googleusercontent.com.evil.example/" }, message()],
    ["no sender URL", {}, message()],
    ["a wrong message type", DIALOG, message({ type: "other" })],
    ["a huge code", DIALOG, message({ code: "x".repeat(5_000) })],
  ])("refuses %s and stores nothing", async (_l, sender, m) => {
    expect(await receiveHandoff(m, sender)).toEqual({ ok: false, error: "refused" });
    expect(await pendingConnectionItem.getValue()).toBeNull();
    expect(await tabs()).toEqual([]);
  });

  it("refuses a code that isn't a Striker connection code", async () => {
    expect(await receiveHandoff(message({ code: "striker1.nope" }), DIALOG)).toEqual({ ok: false, error: "invalid_code" });
    expect(await pendingConnectionItem.getValue()).toBeNull();
  });

  it("checks origins and messages strictly", () => {
    expect(isFromAppsScript(DIALOG.url)).toBe(true);
    expect(isFromAppsScript("not a url")).toBe(false);
    expect(isHandoffMessage(null)).toBe(false);
    expect(isHandoffMessage(message({ sheetName: 3 }))).toBe(false);
  });
});
