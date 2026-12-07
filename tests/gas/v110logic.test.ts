/** Sender 1.10.0: rolling cap, Google's limit, the wake time and the archive rule (pure logic). */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ARCHIVE_AFTER_MS, archivable, withArchive } from "@/apps-script/src/logic/archive";
import { DAY_MS, capFreesAtMs, countSendsLast24h } from "@/apps-script/src/logic/cap";
import { type PlanInput, idleReason, planTick } from "@/apps-script/src/logic/plan";
import { QUEUE_COLUMNS, type LogEntry, type QueueRow } from "@/apps-script/src/logic/rows";
import { contentHash } from "@/apps-script/src/logic/integrity";
import { parseSettings } from "@/apps-script/src/logic/settings";
import { MAX_WAKE_MS, WAKE_SLACK_MS, nextWakeMs } from "@/apps-script/src/logic/wake";
import { OPT_OUT_LINE } from "@/shared/optout";
import { STATUS_REASONS } from "@/shared/types";

const digest = (t: string) => createHash("sha256").update(t).digest("hex");
const MIN = 60_000;
const NOW = Date.UTC(2026, 10, 16, 15, 0); // Mon 10:00 New York

function row(over: Partial<QueueRow> = {}): QueueRow {
  const base = Object.fromEntries(QUEUE_COLUMNS.map((c) => [c, ""])) as unknown as QueueRow;
  const subject = over.subject ?? "Hello";
  const body = over.body ?? `Hi there.\n\n${OPT_OUT_LINE}`;
  return {
    ...base,
    id: "a",
    campaignId: "c",
    to: "a@x.example",
    subject,
    body,
    contentHash: contentHash(subject, body, digest),
    status: "queued",
    approvedAt: new Date(NOW - 60 * MIN).toISOString(),
    attempts: "0",
    ...over,
  };
}
const sent = (queueId: string, at: number): LogEntry => ({ timestamp: new Date(at).toISOString(), queueId, to: `${queueId}@x.example`, status: "sent", code: "" });

const settings = parseSettings({ DEV_MODE: "FALSE", DAILY_SENDS: "3", DAILY_SENDS_MIN: "3", GAP_MIN_MINUTES: "5", GAP_MAX_MINUTES: "5" });
const base: PlanInput = {
  now: new Date(NOW),
  paused: false,
  settings,
  userTimeZone: "America/New_York",
  nextSendAtMs: null,
  log: [],
  rows: [],
  exclusions: [],
  digest,
  dailyCap: 3,
};

describe("rolling 24-hour cap", () => {
  it("counts each email once, over the last 24 hours only", () => {
    const log = [
      sent("old", NOW - DAY_MS), // exactly 24 hours ago: out
      { ...sent("a", NOW - DAY_MS + MIN), status: "sending" },
      sent("a", NOW - DAY_MS + MIN + 1000),
      { ...sent("b", NOW - 60 * MIN), status: "uncertain" },
      { ...sent("c", NOW - 30 * MIN), status: "skipped" }, // never reached Gmail
      sent("future", NOW + MIN),
    ];
    expect(countSendsLast24h(log, new Date(NOW))).toBe(2);
  });

  it("says when the cap frees a place: the oldest counted email turning 24 hours old", () => {
    const log = [sent("a", NOW - 20 * 60 * MIN), sent("b", NOW - 10 * 60 * MIN), sent("c", NOW - 60 * MIN)];
    expect(capFreesAtMs(log, new Date(NOW), 3)).toBe(NOW - 20 * 60 * MIN + DAY_MS);
    expect(capFreesAtMs(log, new Date(NOW), 2)).toBe(NOW - 10 * 60 * MIN + DAY_MS);
    expect(capFreesAtMs(log, new Date(NOW), 4)).toBeNull();
  });

  it("the plan stops at the cap across midnight", () => {
    const lateYesterday = Date.UTC(2026, 10, 16, 4, 0); // Sun 23:00 New York
    const log = [sent("a", lateYesterday), sent("b", lateYesterday + 10 * MIN), sent("c", lateYesterday + 20 * MIN)];
    expect(planTick({ ...base, log, rows: [row()] }).idle).toBe("cap");
  });
});

describe("Google's limit", () => {
  it("holds every send, Send now included, until the hold ends; it is not a pause", () => {
    const rows = [row({ sendNowAt: new Date(NOW - MIN).toISOString() })];
    const held = { ...base, rows, googleLimitUntilMs: NOW + MIN };
    expect(planTick(held).idle).toBe("google_limit");
    expect(idleReason(held)).toBe("google limit");
    expect(planTick({ ...held, googleLimitUntilMs: NOW }).send).toBe(0);
    expect(idleReason({ ...held, paused: true })).toBe("paused");
  });
});

describe("wake time (lighter idle check)", () => {
  const capFor = () => 3;
  const none = { rows: [] as QueueRow[], afterMs: 10 * MIN };

  it("wakes when the gap ends, a little early for trigger drift", () => {
    const input = { ...base, rows: [row()], nextSendAtMs: NOW + 7 * MIN + 20_000 };
    expect(planTick(input).idle).toBe("gap");
    expect(nextWakeMs(input, capFor, none)).toBe(NOW + 8 * MIN - WAKE_SLACK_MS);
  });

  it("wakes when the window opens", () => {
    const early = Date.UTC(2026, 10, 16, 13, 52); // 08:52 New York
    const input = { ...base, now: new Date(early), rows: [row()] };
    expect(nextWakeMs(input, capFor, none)).toBe(Date.UTC(2026, 10, 16, 14, 0) - WAKE_SLACK_MS);
  });

  it("wakes when Google's hold ends or a place frees under the cap", () => {
    expect(nextWakeMs({ ...base, rows: [row()], googleLimitUntilMs: NOW + 3 * MIN }, capFor, none)).toBe(NOW + 3 * MIN - WAKE_SLACK_MS);
    const log = [sent("x", NOW - DAY_MS + 4 * MIN), sent("y", NOW - 60 * MIN), sent("z", NOW - 30 * MIN)];
    expect(nextWakeMs({ ...base, rows: [row()], log }, capFor, none)).toBe(NOW + 4 * MIN - WAKE_SLACK_MS);
  });

  it("waits at most 15 minutes, also while paused or with nothing queued", () => {
    expect(nextWakeMs({ ...base, paused: true, rows: [row()] }, capFor, none)).toBe(NOW + MAX_WAKE_MS - WAKE_SLACK_MS);
    expect(nextWakeMs(base, capFor, none)).toBe(NOW + MAX_WAKE_MS - WAKE_SLACK_MS);
  });

  it("wakes when a row stuck in 'sending' is due for the stuck check", () => {
    const stuck = [row({ status: "sending", updatedAt: new Date(NOW - 4 * MIN).toISOString() })];
    expect(nextWakeMs(base, capFor, { rows: stuck, afterMs: 10 * MIN })).toBe(NOW + 7 * MIN - WAKE_SLACK_MS);
  });
});

describe("archive rule", () => {
  const old = new Date(NOW - ARCHIVE_AFTER_MS - MIN).toISOString();
  const recent = new Date(NOW - ARCHIVE_AFTER_MS + MIN).toISOString();

  it("moves only sent and cancelled rows last changed more than 14 days ago", () => {
    expect(archivable(row({ status: "sent", updatedAt: old }), NOW)).toBe(true);
    expect(archivable(row({ status: "skipped", statusReason: STATUS_REASONS.cancelled, updatedAt: old }), NOW)).toBe(true);
    expect(archivable(row({ status: "sent", updatedAt: recent }), NOW)).toBe(false);
    for (const status of ["queued", "scheduled", "sending", "uncertain", "failed"]) {
      expect(archivable(row({ status, updatedAt: old }), NOW)).toBe(false);
    }
    expect(archivable(row({ status: "skipped", statusReason: STATUS_REASONS.excluded, updatedAt: old }), NOW)).toBe(false);
    expect(archivable(row({ status: "sent", updatedAt: "" }), NOW)).toBe(false);
  });

  it("reads both tabs, the Queue's copy winning after an interrupted move", () => {
    const merged = withArchive([row({ id: "a", status: "queued" })], [row({ id: "a", status: "sent" }), row({ id: "b", status: "sent" })]);
    expect(merged.map((r) => `${r.id}:${r.status}`)).toEqual(["a:queued", "b:sent"]);
  });
});
