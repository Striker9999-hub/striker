import { describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { clampNotNowDays, loadNotNowDays, notNowState, notNowText, saveNotNowDays } from "@/utils/notNow";

const AT = "2026-12-08T10:00:00.000Z";
const day = (n: number) => new Date(Date.parse(AT) + n * 86_400_000);

describe("Not now (sender 1.7.0)", () => {
  it("cooldown: 90 days by default, 30–365", async () => {
    fakeBrowser.reset();
    expect(await loadNotNowDays()).toBe(90);
    expect(await saveNotNowDays("10")).toBe(30);
    expect(await saveNotNowDays(1000)).toBe(365);
    expect(await saveNotNowDays("45.4")).toBe(45);
    expect(await loadNotNowDays()).toBe(45);
    expect(clampNotNowDays("abc")).toBe(90);
  });

  it("counts as contacted until the cooldown passes, then once available", () => {
    expect(notNowState(undefined, 90, day(1))).toBeNull();
    expect(notNowState({ notNowAt: AT }, 90, day(89))).toEqual({ state: "cooling", until: day(90) });
    expect(notNowState({ notNowAt: AT }, 90, day(90))).toEqual({ state: "available", until: day(90) });
    expect(notNowState({ notNowAt: AT, latestAt: "2026-12-01T00:00:00.000Z" }, 30, day(31))?.state).toBe("available");
  });

  it("an email after Not now (in the Sheet or queued here) ends it: back to already contacted", () => {
    expect(notNowState({ notNowAt: AT, latestAt: day(100).toISOString() }, 90, day(120))).toBeNull();
    expect(notNowState({ notNowAt: AT, queuedAt: day(95).toISOString() }, 90, day(120))).toBeNull();
    expect(notNowState({ notNowAt: "not a date" }, 90, day(120))).toBeNull();
  });

  it("says when they can be contacted again, with the year", () => {
    expect(notNowText({ notNowAt: AT }, 90, day(1))).toBe("Not now — can contact again on 8 Mar 2027");
    expect(notNowText({ notNowAt: AT }, 90, day(91))).toBe("Not now — can contact again since 8 Mar 2027");
    expect(notNowText({}, 90, day(1))).toBeNull();
  });
});

describe("Contacts note (sender 1.7.0)", () => {
  it("adds the Not now date to the Sheet notes", async () => {
    const { sheetNotes } = await import("@/utils/contactImport");
    expect(sheetNotes({ prior: "sent", at: "2026-12-01T10:00:00.000Z", notNowAt: AT }, 90, day(1))).toEqual([
      "Already emailed on 1 Dec.",
      "Not now — can contact again on 8 Mar 2027.",
    ]);
    expect(sheetNotes({ prior: "sent" }, 90, day(1))).toEqual(["Already emailed."]);
  });
});
