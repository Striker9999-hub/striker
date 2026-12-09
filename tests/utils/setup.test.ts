import { beforeEach, describe, expect, it, vi } from "vitest";
import { appUrl } from "@/utils/appNav";
import { fakeBrowser } from "wxt/testing/fake-browser";
import {
  isSetupComplete,
  loadSetupProgress,
  markSetupComplete,
  onInstalled,
  recordStartingCap,
  setUninstallPage,
  UNINSTALL_URL,
  saveSetupStep,
  setManualDeploy,
  setupProgressItem,
  startingCapItem,
  templateCopyUrl,
} from "@/utils/setup";
import { deleteAllLocalData } from "@/utils/settings";

beforeEach(() => fakeBrowser.reset());

async function openTabs() {
  return (await browser.tabs.query({})).map((t) => t.url).filter(Boolean);
}

describe("setup progress", () => {
  it("starts at copy, saves each step, and repairs a malformed store", async () => {
    let p = await loadSetupProgress();
    expect(p).toEqual({ step: "copy", completed: [] });
    p = await saveSetupStep(p, "copy", "connect");
    p = await saveSetupStep(p, "connect", "done");
    p = await saveSetupStep(p, null, "connect"); // back
    expect(await loadSetupProgress()).toEqual({ step: "connect", completed: ["copy", "connect"] });
    p = await setManualDeploy(p, true);
    expect(await loadSetupProgress()).toEqual({ step: "connect", completed: ["copy", "connect"], manual: true });
    await setManualDeploy(p, false);
    expect(await loadSetupProgress()).not.toHaveProperty("manual");

    await setupProgressItem.setValue({ step: "nope", completed: ["x"] } as never);
    expect(await loadSetupProgress()).toEqual({ step: "copy", completed: [] });
    await setupProgressItem.setValue({ step: "you", completed: ["copy", "bogus", "copy"] } as never);
    expect(await loadSetupProgress()).toEqual({ step: "done", completed: ["copy", "connect"] });
    // A finished setup from the older 12-step wizard stays finished.
    await setupProgressItem.setValue({ step: "pace", completed: ["welcome"], completedAt: "2026-12-01T00:00:00.000Z" } as never);
    expect(await loadSetupProgress()).toEqual({ step: "done", completed: ["done"], completedAt: "2026-12-01T00:00:00.000Z" });
  });

  it("marks completion and records the starting cap (NFR07)", async () => {
    const p = await markSetupComplete(await loadSetupProgress(), new Date("2026-12-03T08:00:00Z"));
    expect(isSetupComplete(p)).toBe(true);
    expect(await recordStartingCap(10, new Date("2026-12-03T08:00:00Z"))).toEqual({ dailySends: 10, setAt: "2026-12-03" });
    await deleteAllLocalData();
    expect(await setupProgressItem.getValue()).toBeNull();
    expect(await startingCapItem.getValue()).toBeNull();
  });

  it("builds the template copy URL only from a plausible id", () => {
    expect(templateCopyUrl("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789")).toBe(
      "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/copy",
    );
    expect(templateCopyUrl("")).toBeNull();
    expect(templateCopyUrl("abc/../evil")).toBeNull();
  });
});

describe("onInstalled", () => {
  it("opens the welcome page on first install only", async () => {
    await onInstalled({ reason: "update" });
    expect(await openTabs()).toEqual([]);
    await onInstalled({ reason: "install" });
    expect(await openTabs()).toEqual([appUrl("/welcome")]);
  });

  it("opens nothing on install when a sender is already connected", async () => {
    const { connectSender } = await import("@/utils/connection");
    const { CODE, fakeTransport, status } = await import("./fakeSender");
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    await onInstalled({ reason: "install" });
    expect(await openTabs()).toEqual([]);
  });

  it("doesn't reopen it when setup was already completed", async () => {
    await markSetupComplete(await loadSetupProgress());
    await onInstalled({ reason: "install" });
    expect(await openTabs()).toEqual([]);
  });
});

describe("uninstall page", () => {
  it("points Chrome at the stopping guide, with no data in the URL", async () => {
    const set = vi.fn(async () => undefined);
    (browser.runtime as unknown as { setUninstallURL: unknown }).setUninstallURL = set;
    await setUninstallPage();
    expect(set).toHaveBeenCalledWith(UNINSTALL_URL);
    expect(UNINSTALL_URL).toMatch(/\/docs\/guide\/stopping\.md$/);
    expect(UNINSTALL_URL).not.toContain("?");
  });

  it("never throws when the browser refuses", async () => {
    (browser.runtime as unknown as { setUninstallURL: unknown }).setUninstallURL = () => Promise.reject(new Error("no"));
    await expect(setUninstallPage()).resolves.toBeUndefined();
  });
});
