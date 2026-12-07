import { describe, expect, it } from "vitest";
import { estimateSendNow, isOffHours, overCapText, sendNowQuestion, sendNowTiming, sentNowMessage, supportsSendNow } from "@/utils/sendNow";
import { itemActions, statusLabel } from "@/utils/campaign";
import { status } from "./fakeSender";
import { row } from "../helpers/queueRows";

/** Monday 7 Dec 2026, 13:00:20 in London. */
const NOW = new Date(Date.UTC(2026, 11, 7, 13, 0, 20));
/** The dialog shows times on this computer's clock. */
const local = (iso: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
const S = status({ version: "1.8.0" });
const items = [
  row({ id: "a", to: "a@x.co", recipientTimeZone: "Europe/London" }),
  row({ id: "b", to: "b@x.co", recipientTimeZone: "Asia/Tokyo" }),
  row({ id: "c", to: "c@x.co" }),
  row({ id: "d", to: "d@x.co", status: "sent", sentAt: "2026-12-07T12:00:00.000Z" }),
  row({ id: "e", to: "e@x.co", status: "scheduled" }),
];

describe("Send now estimate (1.8.0)", () => {
  it("needs sender 1.8.0", () => {
    expect(supportsSendNow(status({ version: "1.7.0" }))).toBe(false);
    expect(supportsSendNow(S)).toBe(true);
  });

  it("first on the next run, then every 5 minutes, in the Sheet's order; sent rows are left out", () => {
    const e = estimateSendNow(new Set(["e", "c", "a", "d"]), items, S, NOW);
    expect(e.send.map((i) => i.id)).toEqual(["a", "c", "e"]);
    expect(e.first.toISOString()).toBe("2026-12-07T13:01:00.000Z");
    expect(e.done.toISOString()).toBe("2026-12-07T13:11:00.000Z");
    expect(e.overCap).toBe(0);
    expect(sendNowQuestion(e.send.length)).toBe("Send 3 emails now?");
    expect(sendNowTiming(e, NOW)).toBe(`First one in about a minute, then one every 5 minutes (done around ${local("2026-12-07T13:11:00Z")}).`);
  });

  it("never sooner than 5 minutes after the last send", () => {
    const recent = [...items, row({ id: "r", status: "sent", sentAt: "2026-12-07T12:58:00.000Z" })];
    const e = estimateSendNow(new Set(["a"]), recent, S, NOW);
    expect(e.first.toISOString()).toBe("2026-12-07T13:03:00.000Z");
    expect(sendNowTiming(e, NOW)).toBe(`It goes in about 3 minutes (around ${local("2026-12-07T13:03:00Z")}).`);
  });

  it("keeps what today's cap can't take on the normal schedule, counting emails already marked", () => {
    const marked = [...items, row({ id: "m", sendNowAt: NOW.toISOString() })];
    const e = estimateSendNow(new Set(["a", "b", "c"]), marked, status({ ...S, sentToday: 37, dailyCap: 40 }), NOW);
    expect(e.send.map((i) => i.id)).toEqual(["a", "b"]);
    expect(e.overCap).toBe(1);
    expect(overCapText(e.overCap, e.send.length)).toBe("Today's sending limit leaves room for 2: 1 other email stays on the normal schedule.");
    expect(overCapText(2, 0)).toMatch(/no room left: these emails stay/);
    expect(overCapText(0, 3)).toBeNull();
  });

  it("lists recipients outside 08:00–20:00 or on a weekend, with their local time; no zone means the sender's fallback", () => {
    const e = estimateSendNow(new Set(["a", "b", "c"]), items, S, NOW);
    expect(e.offHours.map((o) => [o.item.id, o.local, o.timeZone])).toEqual([["b", "Mon 22:06", "Asia/Tokyo"]]);
    const ny = estimateSendNow(new Set(["c"]), items, status({ ...S, window: { ...S.window, timeZone: "America/New_York" } }), NOW);
    expect(ny.offHours).toEqual([]); // 08:01 in New York is polite
    const early = estimateSendNow(new Set(["c"]), items, status({ ...S, window: { ...S.window, timeZone: "America/Los_Angeles" } }), NOW);
    expect(early.offHours.map((o) => o.local)).toEqual(["Mon 05:01"]);
  });

  it("weekends and the edges of 08:00–20:00", () => {
    expect(isOffHours(new Date("2026-12-05T12:00:00Z"), "Europe/London")).toBe(true); // Saturday
    expect(isOffHours(new Date("2026-12-07T08:00:00Z"), "Europe/London")).toBe(false);
    expect(isOffHours(new Date("2026-12-07T07:59:00Z"), "Europe/London")).toBe(true);
    expect(isOffHours(new Date("2026-12-07T19:59:00Z"), "Europe/London")).toBe(false);
    expect(isOffHours(new Date("2026-12-07T20:00:00Z"), "Europe/London")).toBe(true);
  });

  it("labels, actions and messages", () => {
    const marked = row({ id: "m", sendNowAt: NOW.toISOString() });
    expect(statusLabel(marked)).toBe("Sending now");
    expect(statusLabel({ ...marked, status: "sent" })).toBe("Sent");
    expect(statusLabel(row({}))).toBe("Queued");
    expect(itemActions(marked)).toEqual(["undoSendNow", "edit", "remove"]);
    expect(itemActions(row({}))).toEqual(["edit", "remove"]);
    expect(sentNowMessage(3, 1, 0)).toBe("3 emails go out now, one every 5 minutes. 1 stays on the normal schedule (today's sending limit).");
    expect(sentNowMessage(1, 0, 2)).toBe("1 email goes out now. 2 weren't waiting any more.");
  });
});
