import { describe, expect, it } from "vitest";
import type { QueueItemView } from "@/shared/types";
import { OPT_OUT_LINE } from "@/shared/optout";
import { canResume, deletedMessage, draftTextOf, groupCampaigns, itemActions, outcomeMap, percent, progressText, reasonText, resumeConfirmation, stats } from "@/utils/campaign";

const row = (over: Partial<QueueItemView>): QueueItemView => ({
  id: "x",
  campaignId: "c1",
  batchId: "b",
  approvedAt: "2026-12-07T01:00:00.000Z",
  to: "a@x.co",
  recipientTimeZone: "",
  subject: "s",
  status: "queued",
  statusReason: "",
  attempts: "0",
  scheduledAt: "",
  sentAt: "",
  updatedAt: "",
  ...over,
});

describe("campaign helpers (M7)", () => {
  it("offers only the safe next step per status (C4–C7)", () => {
    expect(itemActions(row({ status: "queued" }))).toEqual(["edit", "remove"]);
    expect(itemActions(row({ status: "scheduled" }))).toEqual(["edit", "remove"]);
    expect(itemActions(row({ status: "sending" }))).toEqual([]);
    expect(itemActions(row({ status: "sent" }))).toEqual(["outcomes"]);
    expect(itemActions(row({ status: "failed", statusReason: "temporary errors: retries exhausted" }))).toEqual(["retry"]);
    expect(itemActions(row({ status: "failed", statusReason: "invalid recipient" }))).toEqual([]);
    expect(itemActions(row({ status: "skipped", statusReason: "cancelled" }))).toEqual(["restore"]);
    expect(itemActions(row({ status: "skipped", statusReason: "removed by user" }))).toEqual(["restore"]);
    expect(itemActions(row({ status: "skipped", statusReason: "excluded" }))).toEqual([]);
    expect(itemActions(row({ status: "uncertain" }))).toEqual(["resolve"]);
  });

  it("puts reasons in words, keeping unknown ones as they are", () => {
    expect(reasonText(row({ statusReason: "invalid recipient" }))).toBe("Gmail said the address is invalid");
    expect(reasonText(row({ statusReason: "content_changed" }))).toBe("Edited in the Sheet after approval");
    expect(reasonText(row({ statusReason: "something new" }))).toBe("something new");
    expect(reasonText(row({}))).toBe("");
  });

  it("groups by campaign, newest first, with progress and the next send", () => {
    const cs = groupCampaigns([
      row({ id: "1", campaignId: "old", approvedAt: "2026-12-01T00:00:00.000Z", status: "sent" }),
      row({ id: "2", campaignId: "new", approvedAt: "2026-12-07T00:00:00.000Z", status: "scheduled", scheduledAt: "2026-12-07T03:00:00.000Z" }),
      row({ id: "3", campaignId: "new", approvedAt: "2026-12-07T05:00:00.000Z", status: "failed" }),
      row({ id: "4", campaignId: "old", status: "uncertain" }),
    ]);
    expect(cs.map((c) => [c.id, c.items.map((i) => i.id), c.next])).toEqual([
      ["new", ["2", "3"], "2026-12-07T03:00:00.000Z"],
      ["old", ["1", "4"], null],
    ]);
    expect(cs[0]!.approvedAt).toBe("2026-12-07T00:00:00.000Z");
    expect(progressText(cs[0]!)).toBe("0 of 2 sent · 1 failed · 1 waiting");
    expect(progressText(cs[1]!)).toBe("1 of 2 sent · 1 to check");
  });

  it("counts outcomes once per contact that was sent an email", () => {
    const items = [
      row({ to: "a@x.co", status: "sent" }),
      row({ to: "A@x.co", status: "sent" }),
      row({ to: "b@x.co", status: "sent" }),
      row({ to: "c@x.co", status: "queued" }),
    ];
    const m = outcomeMap([
      { to: "a@x.co", outcomes: ["replied", "positive", "interview"], at: "" },
      { to: "b@x.co", outcomes: ["bounced"], at: "" },
      { to: "c@x.co", outcomes: ["opted_out"], at: "" },
    ]);
    expect(stats(items, m)).toEqual({ sent: 2, replied: 1, positive: 1, interview: 1, not_now: 0, opted_out: 0, bounced: 1 });
    expect(percent(1, 2)).toBe("50%");
    expect(percent(0, 0)).toBe("–");
  });

  it("confirms risky resumes and blocks an auth resume until access is back", () => {
    expect(resumeConfirmation("user")).toBeNull();
    expect(resumeConfirmation("quota")).toMatch(/sending limit/);
    expect(resumeConfirmation("bounces")).toMatch(/checking the bounced addresses/);
    expect(canResume({ paused: true, pauseReason: "auth", needsAuthorization: true })).toBe(false);
    expect(canResume({ paused: true, pauseReason: "auth", needsAuthorization: false })).toBe(true);
    expect(canResume({ paused: false, pauseReason: null, needsAuthorization: false })).toBe(false);
  });

  it("finds the draft text inside a queued body only when the signature and opt-out are as added", () => {
    expect(draftTextOf(`Hi Ann,\n\nText.\n\nBest,\n\nJane\n\n${OPT_OUT_LINE}`, "Jane")).toBe("Hi Ann,\n\nText.\n\nBest,");
    expect(draftTextOf(`Hi Ann,\n\nText.\n\n${OPT_OUT_LINE}`, "")).toBe("Hi Ann,\n\nText.");
    expect(draftTextOf(`Hi Ann,\n\nText.\n\nJ.\n\n${OPT_OUT_LINE}`, "Jane")).toBeNull();
  });
});

describe("deleting a campaign (sender 1.6.0)", () => {
  it("says what happened, with singular and plural", () => {
    const base = { cancelled: 0, removedRows: 2, removedLogLines: 3, keptLogLines: 0, suppressed: 0, forgotten: 0, checked: [], contacts: [] };
    expect(deletedMessage(base)).toBe("Campaign deleted.");
    expect(deletedMessage({ ...base, cancelled: 2, suppressed: 3 })).toBe("Campaign deleted. 2 emails not sent yet were cancelled. 3 emailed addresses are remembered, so Striker won't email them again.");
    expect(deletedMessage({ ...base, forgotten: 1, keptLogLines: 1 })).toMatch(/^Campaign deleted\. 1 emailed address was forgotten: you can email it again\. .*SendLog keeps this campaign.s send records from/);
    expect(deletedMessage(null)).toBe("Campaign deleted. Your Sheet no longer had it.");
  });
});
