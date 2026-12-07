import { describe, expect, it } from "vitest";
import { recentSentRecipients } from "@/apps-script/src/logic/bounces";
import { changeEntries, expandChange, foldOutcomes, type OutcomeEntry } from "@/apps-script/src/logic/outcomes";
import { buildPauseAlert } from "@/apps-script/src/logic/pauseAlert";
import { isAlertEmailOn, parseSettings } from "@/apps-script/src/logic/settings";
import { OPT_OUT_LINE } from "@/shared/optout";

const e = (to: string, outcome: string, action: string, timestamp = "2026-12-07T01:00:00.000Z"): OutcomeEntry => ({ timestamp, to, campaignId: "c", outcome, action, source: "user" });

describe("outcomes (M7 §7)", () => {
  it("implies lower levels on add and removes dependents on remove (C8)", () => {
    expect(expandChange("interview", "add")).toEqual(["interview", "positive", "replied"]);
    expect(expandChange("replied", "remove")).toEqual(["replied", "positive", "not_now", "interview"]);
    expect(expandChange("not_now", "add")).toEqual(["not_now", "replied"]);
    expect(expandChange("opted_out", "add")).toEqual(["opted_out"]);
  });

  it("folds the log: last action per outcome wins, addresses normalised, junk ignored", () => {
    const m = foldOutcomes([
      e("A@x.co", "replied", "add"),
      e("a@x.co", "positive", "add", "2026-12-07T02:00:00.000Z"),
      e("a@x.co", "replied", "remove", "2026-12-07T01:30:00.000Z"),
      e("a@x.co", "hired", "add"),
      e("not an address", "replied", "add"),
      e("b@x.co", "bounced", "add"),
      e("b@x.co", "bounced", "remove"),
    ]);
    expect([...m.values()]).toEqual([{ to: "a@x.co", outcomes: ["positive"], at: "2026-12-07T02:00:00.000Z" }]);
  });

  it("writes only real changes", () => {
    expect(changeEntries(["replied"], "a@x.co", "positive", "add", "c", "user", "t").map((x) => x.outcome)).toEqual(["positive"]);
    expect(changeEntries(["replied"], "a@x.co", "replied", "remove", "c", "user", "t").map((x) => x.outcome)).toEqual(["replied"]);
    expect(changeEntries([], "a@x.co", "interview", "remove", "c", "user", "t")).toEqual([]);
  });
});

describe("pause alert (M7 C12)", () => {
  it("is on unless ALERT_EMAIL clearly says off", () => {
    for (const v of [undefined, "", "TRUE", "yes", "anything"]) expect(isAlertEmailOn(v)).toBe(true);
    for (const v of ["FALSE", " false ", "no", "OFF", "0"]) expect(isAlertEmailOn(v)).toBe(false);
    expect(parseSettings({}).alertEmail).toBe(true);
  });

  it("has fixed content with the opt-out line", () => {
    for (const r of ["quota", "auth", "bounces"] as const) {
      const a = buildPauseAlert(r);
      expect(a.subject).toBe("Striker paused sending");
      expect(a.body).toContain(OPT_OUT_LINE);
    }
  });

  it("never takes a place in the bounce window", () => {
    const log = [
      { timestamp: "t", queueId: "1", to: "a@x.co", status: "sent", code: "" },
      { timestamp: "t", queueId: "alert-1", to: "me@x.co", status: "sent", code: "pause_alert" },
      { timestamp: "t", queueId: "test-1", to: "me@x.co", status: "sent", code: "test_email" },
    ];
    expect(recentSentRecipients(log)).toEqual(["a@x.co"]);
  });
});
