import { describe, expect, it } from "vitest";
import { clampSendSettings } from "@/shared/limits";
import { estimateTodayFit, todayFitText } from "@/utils/todayFit";
import { dailyTotal } from "@/apps-script/src/logic/cap";
import { status } from "./fakeSender";
import { row } from "../helpers/queueRows";

const LONDON = { sheetTimeZone: "Europe/London", window: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", timeZone: "Europe/London" } };
const S = (over: Record<string, unknown> = {}) => status({ version: "1.9.0", ...LONDON, settings: clampSendSettings({ dailySends: 70, dailySendsMin: 40 }), dailyCap: 70, ...over });
const many = (n: number, over = {}) => Array.from({ length: n }, (_, i) => row({ id: `r${i}`, to: `r${i}@x.co`, ...over }));

describe("today's fit (1.9.0)", () => {
  it("everything fits: no message", () => {
    const now = new Date("2026-12-07T09:00:00Z"); // Monday 09:00 London
    const fit = estimateTodayFit(many(10), S(), now);
    expect(fit).toMatchObject({ today: 10, later: 0, reason: null });
    expect(todayFitText(fit, now, "Europe/London")).toBeNull();
  });

  it("late in the day the business hours run out: about N go tomorrow", () => {
    const now = new Date("2026-12-07T16:00:00Z"); // Monday 16:00: one hour left, about 11 at 5.5 min
    const fit = estimateTodayFit(many(23), S(), now);
    expect(fit.today).toBe(11);
    expect(fit.later).toBe(12);
    expect(fit.reason).toBe("hours");
    expect(todayFitText(fit, now, "Europe/London")).toBe("About 12 emails will go tomorrow (they don't fit in the recipients' business hours today at the current gap).");
  });

  it("today's total stops them; Friday's leftovers go on Monday; more than a day's minimum goes over several days", () => {
    const fri = new Date("2026-12-11T09:00:00Z");
    const fit = estimateTodayFit(many(30), S({ dailyCap: 20, sentToday: 15, settings: clampSendSettings({ dailySends: 20, dailySendsMin: 20 }) }), fri);
    expect(fit).toMatchObject({ today: 5, later: 25, reason: "cap" });
    expect(todayFitText(fit, fri, "Europe/London")).toBe("About 25 emails will go over the next sending days, starting on Monday (today's total is reached).");
  });

  it("recipients in another zone wait for their own hours; Send now emails go first whatever the hour", () => {
    const now = new Date("2026-12-07T09:00:00Z"); // 18:00 in Tokyo
    const items = [...many(3, { recipientTimeZone: "Asia/Tokyo" }), row({ id: "n", to: "n@x.co", recipientTimeZone: "Asia/Tokyo", sendNowAt: now.toISOString() })];
    const fit = estimateTodayFit(items, S(), now);
    expect(fit).toMatchObject({ today: 1, later: 3, reason: "hours" });
  });
});

describe("dailyTotal (sender 1.9.0)", () => {
  const digest = (t: string) => [...t].reduce((h, c) => ((h * 31 + c.charCodeAt(0)) >>> 0), 7).toString(16).padStart(8, "0");
  it("min = max gives that number; otherwise a stable pick inside the range per day", () => {
    expect(dailyTotal({ dailySends: 20, dailySendsMin: 20 }, "2026-12-07", "seed", digest)).toBe(20);
    const days = Array.from({ length: 30 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    const picks = days.map((d) => dailyTotal({ dailySends: 70, dailySendsMin: 40 }, d, "seed", digest));
    expect(picks.every((p) => p >= 40 && p <= 70)).toBe(true);
    expect(new Set(picks).size).toBeGreaterThan(5);
    expect(dailyTotal({ dailySends: 70, dailySendsMin: 40 }, days[3]!, "seed", digest)).toBe(picks[3]);
    expect(dailyTotal({ dailySends: 999, dailySendsMin: 999 }, days[0]!, "seed", digest)).toBe(70);
  });
});
