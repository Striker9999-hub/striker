import { describe, expect, it } from "vitest";
import { type StatusForText, formatDays, isSameDayIn, statusLine, uncertainWarning } from "@/shared/statusText";

const base: StatusForText = {
  paused: false,
  pauseReason: null,
  idleReason: null,
  nextSendAt: "2026-11-16T19:32:00.000Z",
  sentToday: 7,
  dailyCap: 40,
  window: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", timeZone: "Europe/London" },
};

describe("statusLine", () => {
  it.each([
    [{}, "Sending: next email within a minute."],
    [{ idleReason: "waiting for gap" }, "Sending: next email at 14:32."],
    [{ idleReason: "outside window" }, "Waiting for the sending window (Mon–Fri 09:00–17:00)."],
    [{ idleReason: "cap reached", sentToday: 40 }, "Daily limit reached (40/40). Continues tomorrow."],
    [{ idleReason: "nothing queued" }, "Nothing to send."],
    [{ paused: true, pauseReason: "bounces", idleReason: "paused" }, expect.stringContaining("bounced")],
    [{ paused: true, pauseReason: null, idleReason: "paused" }, "Paused by you."],
  ] as const)("%j", (over, text) => {
    expect(statusLine({ ...base, ...over } as StatusForText, { timeZone: "America/New_York" })).toEqual(text);
  });

  it("never shows a past nextSendAt outside 'waiting for gap'", () => {
    for (const idleReason of [null, "outside window", "cap reached", "nothing queued"] as const) {
      expect(statusLine({ ...base, idleReason }, { timeZone: "America/New_York" })).not.toContain("14:32");
    }
  });

  it("adds the fallback zone for the Sheet dialog", () => {
    expect(statusLine({ ...base, idleReason: "outside window" }, { windowTimeZone: true })).toBe(
      "Waiting for the sending window (Mon–Fri 09:00–17:00, Europe/London for recipients without a time zone).",
    );
  });
});

describe("formatDays", () => {
  it.each([
    [[1, 2, 3, 4, 5], "Mon–Fri"],
    [[2, 3, 4], "Tue–Thu"],
    [[1, 3, 5], "Mon, Wed, Fri"],
    [[4, 2], "Tue, Thu"],
    [[5], "Fri"],
  ])("%j → %s", (days, text) => {
    expect(formatDays(days)).toBe(text);
  });
});

describe("uncertainWarning", () => {
  it("is null at zero and counts otherwise", () => {
    expect(uncertainWarning(0)).toBeNull();
    expect(uncertainWarning(1)).toMatch(/^1 email may or may not have gone out\./);
    expect(uncertainWarning(4)).toMatch(/^4 emails may/);
  });
});

describe("isSameDayIn", () => {
  const now = new Date("2026-12-03T23:30:00.000Z"); // 3 Dec in London, 4 Dec in Manila
  it("compares calendar days in the given time zone", () => {
    expect(isSameDayIn("2026-12-03T00:10:00.000Z", now, "Europe/London")).toBe(true);
    expect(isSameDayIn("2026-12-03T00:10:00.000Z", now, "Asia/Manila")).toBe(false);
    expect(isSameDayIn("2026-12-03T16:30:00.000Z", now, "Asia/Manila")).toBe(true); // 4 Dec 00:30 Manila
    expect(isSameDayIn("2026-12-02T23:59:00.000Z", now, "Europe/London")).toBe(false);
  });
  it("is false for a missing or bad time or zone", () => {
    expect(isSameDayIn(null, now, "Europe/London")).toBe(false);
    expect(isSameDayIn(undefined, now, "Europe/London")).toBe(false);
    expect(isSameDayIn("nope", now, "Europe/London")).toBe(false);
    expect(isSameDayIn(now.toISOString(), now, "Not/AZone")).toBe(false);
  });
});
