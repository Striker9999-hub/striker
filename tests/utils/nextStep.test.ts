import { describe, expect, it } from "vitest";
import { nextStep, type NextStepInput } from "@/utils/nextStep";

const counts = { queued: 0, scheduled: 0, sending: 0, sent: 0, failed: 0, skipped: 0, uncertain: 0 };
const base: NextStepInput = { setup: "done", connected: true, status: { paused: false, pauseReason: null, counts }, campaign: null, toPrepare: 0 };

describe("nextStep (M9 §6)", () => {
  it("takes the first rule that applies, in order", () => {
    const all: NextStepInput = {
      ...base,
      status: { paused: true, pauseReason: "quota", counts: { ...counts, uncertain: 1 } },
      campaign: { step: "review", toReview: 3, approved: 0, undrafted: 0 },
      toPrepare: 5,
      newReplies: 2,
      followUpsDue: 1,
    };
    expect(nextStep({ ...all, setup: "not_started" })).toEqual({ label: "Start setup", route: "/setup" });
    expect(nextStep({ ...all, setup: "started" }).label).toBe("Finish setup");
    expect(nextStep({ ...all, connected: false })).toEqual({ label: "Connect your sender", route: "/settings" });
    expect(nextStep(all)).toEqual({ label: "See why sending paused", route: "/campaigns/all" });
    const notPaused = { ...all, status: { ...all.status!, paused: false, pauseReason: null } };
    expect(nextStep(notPaused)).toEqual({ label: "Check 1 email", route: "/campaigns/all" });
    const clear = { ...notPaused, status: { ...notPaused.status, counts } };
    expect(nextStep(clear)).toEqual({ label: "Review 3 emails", route: "/campaigns/current/review" });
    expect(nextStep({ ...clear, campaign: { step: "review", toReview: 0, approved: 2, undrafted: 0 } })).toEqual({ label: "Queue 2 approved emails", route: "/campaigns/current/send" });
    expect(nextStep({ ...clear, campaign: { step: "prepare", toReview: 0, approved: 0, undrafted: 4 } })).toEqual({ label: "Prepare 4 emails", route: "/campaigns/current/prepare" });
    expect(nextStep({ ...clear, campaign: null })).toEqual({ label: "Prepare 5 emails", route: "/campaigns/current/contacts" });
    expect(nextStep({ ...clear, campaign: null, toPrepare: 0 })).toEqual({ label: "See 2 new replies", route: "/campaigns/all" });
    expect(nextStep({ ...clear, campaign: null, toPrepare: 0, newReplies: 0 }).label).toBe("Draft 1 follow-up");
    expect(nextStep(base)).toEqual({ label: "Start a campaign", route: "/campaigns/current/contacts" });
  });

  it("a pause by you isn't a step to take", () => {
    expect(nextStep({ ...base, status: { paused: true, pauseReason: "user", counts } }).label).toBe("Start a campaign");
  });
});

describe("old pages forward (U10)", () => {
  it("maps each page to its route", async () => {
    const { forwardRoute } = await import("@/utils/oldPages");
    expect(forwardRoute("options", "")).toBe("/settings");
    expect(forwardRoute("profile", "#template")).toBe("/profile/template");
    expect(forwardRoute("profile", "")).toBe("/profile");
    expect(forwardRoute("contacts", "")).toBe("/contacts");
    expect(forwardRoute("research", "")).toBe("/campaigns/current/prepare");
    expect(forwardRoute("drafts", "")).toBe("/campaigns/current/review");
    expect(forwardRoute("campaign", "")).toBe("/campaigns/all");
    expect(forwardRoute("setup", "")).toBe("/setup");
  });
});
