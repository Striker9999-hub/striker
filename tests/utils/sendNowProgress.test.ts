/** Send now progress in Send & track (9 Dec 2026): "Sending now · #3 of 9, about 15 min left". */
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { loadSendNowRun, rememberSendNow, sendNowLabel, sendNowProgress } from "@/utils/sendNow";
import { row } from "../helpers/queueRows";

const NOW = new Date("2026-12-09T07:00:00Z");
const MIN = 60_000;
const at = NOW.toISOString();

beforeEach(() => fakeBrowser.reset());

describe("sendNowProgress", () => {
  const ids = Array.from({ length: 9 }, (_, i) => `e${i + 1}`);
  const items = ids.map((id, i) =>
    i < 2
      ? row({ id, status: "sent", sentAt: new Date(NOW.getTime() - (10 - i * 5) * MIN).toISOString() })
      : i === 2
        ? row({ id, status: "scheduled", sendNowAt: at, scheduledAt: new Date(NOW.getTime() + 5 * MIN).toISOString() })
        : row({ id, status: "queued", sendNowAt: at }),
  );

  it("counts the sent ones, then one every 5 minutes from the scheduled one", () => {
    const p = sendNowProgress(items, { ids, at }, NOW);
    expect(p.size).toBe(7);
    expect(p.get("e3")).toEqual({ position: 3, total: 9, minutes: 5 });
    expect(sendNowLabel(p.get("e3")!)).toBe("Sending now · #3 of 9, about 5 min left");
    expect(sendNowLabel(p.get("e5")!)).toBe("Sending now · #5 of 9, about 15 min left");
    expect(p.get("e9")).toEqual({ position: 9, total: 9, minutes: 35 });
    // Sent emails have no place: they show "Sent" with their time.
    expect(p.has("e1")).toBe(false);
  });

  it("puts the one being sent first, and works without a stored run", () => {
    const sending = items.map((i) => (i.id === "e4" ? { ...i, status: "sending", sendNowAt: "" } : i));
    const p = sendNowProgress(sending, { ids, at }, NOW);
    expect(p.get("e4")).toEqual({ position: 3, total: 9, minutes: 1 });
    expect(p.get("e3")?.position).toBe(4);
    const alone = sendNowProgress(items, null, NOW);
    expect(alone.get("e3")).toEqual({ position: 1, total: 7, minutes: 5 });
  });

  it("is empty when the run is over", () => {
    expect(sendNowProgress(items.map((i) => ({ ...i, status: "sent", sendNowAt: "" })), { ids, at }, NOW).size).toBe(0);
  });
});

describe("rememberSendNow", () => {
  it("extends a run still going and starts over after one has finished", async () => {
    const going = [row({ id: "a", status: "queued", sendNowAt: at }), row({ id: "b", status: "sent" })];
    expect((await rememberSendNow(["a", "b"], going, NOW))?.ids).toEqual(["a", "b"]);
    expect((await rememberSendNow(["c"], going, NOW))?.ids).toEqual(["a", "b", "c"]);
    const done = [row({ id: "a", status: "sent" }), row({ id: "b", status: "sent" }), row({ id: "c", status: "sent" })];
    expect((await rememberSendNow(["d"], done, NOW))?.ids).toEqual(["d"]);
    expect((await loadSendNowRun())?.ids).toEqual(["d"]);
  });
});

describe("Send now and weekend notes (sender 1.14.0)", () => {
  it("never counts a weekend note, and says why it stays", async () => {
    const { estimateSendNow, sentNowMessage } = await import("@/utils/sendNow");
    const items = [row({ id: "w", status: "queued", window: "weekend" }), row({ id: "n", status: "queued" })];
    const e = estimateSendNow(new Set(["w", "n"]), items, { sentToday: 0, dailyCap: 40, window: undefined, sheetTimeZone: "UTC" } as never, NOW);
    expect(e.send.map((i) => i.id)).toEqual(["n"]);
    expect(sentNowMessage(1, 0, 0, 1)).toBe("1 email goes out now. 1 is a weekend note: it goes only Saturday or Sunday, 10:00–16:00 their time.");
  });
});
