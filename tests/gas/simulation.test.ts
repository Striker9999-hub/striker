/**
 * A week of the real sender, minute by minute (user's simulation, 16 Dec
 * 2026, made permanent): 40 emails to 8 time zones, one of them unknown,
 * from a Sheet in Singapore. Every send must land inside the recipient's
 * Mon–Fri 09:00–17:00; unknown locations use FALLBACK_TZ, which new Sheets
 * set to America/New_York (1.18.0). Also checks the gap and the cap.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { buildGas } from "@/scripts/build-gas.mjs";
import { LEGACY_OPT_OUT_LINES } from "@/shared/optout";
import { GasRuntime } from "./harness";

const MIN = 60_000;
/** Monday 16 Nov 2026, 00:00 UTC (08:00 in Singapore). */
const MONDAY = Date.UTC(2026, 10, 16, 0, 0);
const ZONES = ["America/New_York", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Asia/Tokyo", "Australia/Sydney", undefined] as const;

let rebuilt = "";
beforeAll(async () => {
  rebuilt = await buildGas();
});

function local(at: number, zone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday")), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

describe("a week of sending, minute by minute (40 emails, 8 time zones)", () => {
  it("sends every email inside its recipient's window, unknown locations on New York hours", { timeout: 600_000 }, () => {
    const rt = new GasRuntime(rebuilt, { startMs: MONDAY, seed: 40, timeZone: "Asia/Singapore" });
    rt.setUp();
    const fallback = rt.sheet("Settings")!.data.find((r) => r[0] === "FALLBACK_TZ")?.[1];
    expect(fallback).toBe("America/New_York");
    rt.setSetting("DEV_MODE", "FALSE");
    rt.setSetting("DAILY_SENDS", "70");
    rt.setSetting("DAILY_SENDS_MIN", "70");
    rt.setSetting("GAP_MIN", "5");
    rt.setSetting("GAP_MAX", "6");

    const zoneOf = new Map<string, string>();
    const items = Array.from({ length: 40 }, (_, i) => {
      const zone = ZONES[i % ZONES.length];
      const to = `person${i}@company${i}.example`;
      zoneOf.set(to, zone ?? "America/New_York");
      const body = `Hi ${i},\n\nI enjoyed your team's engineering post.\n\n${LEGACY_OPT_OUT_LINES[0]}\n\nBest,\nSam`;
      return { id: `e${i}`, campaignId: "sim", to, subject: `Hello (${i})`, body, ...(zone ? { recipientTimeZone: zone } : {}) };
    });
    const added = rt.doPost({ secret: rt.props.get("SECRET"), action: "addToQueue", payload: { batchId: "sim", approvedAt: new Date(MONDAY - MIN).toISOString(), items } }) as {
      response: { ok: boolean; data: { added: number } };
    };
    expect(added.response).toMatchObject({ ok: true, data: { added: 40 } });

    for (let m = 0; m < 7 * 24 * 60; m++) {
      rt.now += MIN;
      rt.call("strikerTick");
    }

    const sends = rt.sent.filter((s) => zoneOf.has(s.to)).sort((a, b) => a.date - b.date);
    expect(new Set(sends.map((s) => s.to)).size).toBe(40);
    expect(sends).toHaveLength(40);
    const outside = sends.filter((s) => {
      const t = local(s.date, zoneOf.get(s.to)!);
      return t.day < 1 || t.day > 5 || t.minutes < 9 * 60 || t.minutes >= 17 * 60;
    });
    expect(outside.map((s) => `${s.to} ${new Date(s.date).toISOString()}`)).toEqual([]);
    for (let i = 1; i < sends.length; i++) expect(sends[i]!.date - sends[i - 1]!.date).toBeGreaterThanOrEqual(5 * MIN);
    for (const s of sends) expect(sends.filter((x) => x.date > s.date - 24 * 60 * MIN && x.date <= s.date).length).toBeLessThanOrEqual(70);
    expect(rt.queueRows().every((r) => r.status === "sent")).toBe(true);
  });
});
