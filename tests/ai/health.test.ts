import { describe, expect, it } from "vitest";
import { afterFailure, afterSuccess, availability, BACKOFF_MINUTES, healthDot, nextUtcMidnight, reenabled } from "@/utils/ai/health";

const NOW = Date.UTC(2026, 11, 8, 15, 0);

describe("provider health", () => {
  it("bad key and payment disable the provider until re-enabled", () => {
    const h = afterFailure({}, { cls: "bad_key" }, NOW);
    expect(availability(h, NOW)).toEqual({ ok: false, why: "disabled" });
    expect(healthDot(h, NOW)).toBe("red");
    expect(availability(afterSuccess(h), NOW).ok).toBe(false); // a success elsewhere doesn't undo it
    expect(availability(reenabled(h), NOW).ok).toBe(true);
    expect(afterFailure({}, { cls: "payment" }, NOW).disabled?.cls).toBe("payment");
  });

  it("quota today holds until the provider's reset, else midnight UTC", () => {
    expect(afterFailure({}, { cls: "quota_today" }, NOW).heldUntil).toBe(Date.UTC(2026, 11, 9));
    expect(afterFailure({}, { cls: "quota_today", resetAt: NOW + 3_600_000 }, NOW).heldUntil).toBe(NOW + 3_600_000);
    const h = afterFailure({}, { cls: "quota_today" }, NOW);
    expect(availability(h, NOW)).toMatchObject({ ok: false, why: "held" });
    expect(availability(h, Date.UTC(2026, 11, 9, 0, 1)).ok).toBe(true);
    expect(healthDot(h, NOW)).toBe("amber");
  });

  it("an outage backs off 1, 5, 15, 60 minutes and a success clears it; a timeout leaves health alone", () => {
    let h = {};
    for (const m of [...BACKOFF_MINUTES, 60]) {
      h = afterFailure(h, { cls: "outage" }, NOW);
      expect((h as { backoff: { until: number } }).backoff.until).toBe(NOW + m * 60_000);
    }
    expect(afterSuccess(h)).toEqual({});
    expect(afterFailure({}, { cls: "timeout" }, NOW)).toEqual({});
  });

  it("an unseen model change shows amber", () => {
    const h = { modelChange: { from: "a", to: "b", at: "x" } };
    expect(healthDot(h, NOW)).toBe("amber");
    expect(healthDot({ modelChange: { ...h.modelChange, seen: true as const } }, NOW)).toBe("green");
  });

  it("other classes leave health alone", () => {
    expect(afterFailure({}, { cls: "unreadable" }, NOW)).toEqual({});
    expect(afterFailure({}, { cls: "blocked" }, NOW)).toEqual({});
  });

  it("nextUtcMidnight", () => expect(nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59))).toBe(Date.UTC(2027, 0, 1)));
});
