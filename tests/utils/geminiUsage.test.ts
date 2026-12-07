import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import {
  cleanBudget,
  effectiveBudget,
  forgetLearnedLimit,
  loadBudget,
  loadLearnedLimit,
  countedGenerate,
  estimate,
  estimateText,
  loadUsage,
  nextReset,
  pacificDay,
  recordRequest,
  saveBudget,
} from "@/utils/geminiUsage";
import { dailyLimitReply, geminiReply, restoreGemini, useFakeGemini } from "../helpers/fakeGemini";

beforeEach(() => fakeBrowser.reset());
afterEach(() => restoreGemini());

const REQ = { key: "AIzaTestKey", system: "s", prompt: "p", schema: { type: "OBJECT" } };

describe("Pacific day", () => {
  it("follows Pacific time, not UTC", () => {
    expect(pacificDay(new Date("2026-12-07T07:59:00Z"))).toBe("2026-12-06");
    expect(pacificDay(new Date("2026-12-07T08:00:00Z"))).toBe("2026-12-07");
    expect(pacificDay(new Date("2026-07-07T07:00:00Z"))).toBe("2026-07-07");
  });
  it("finds the next reset", () => {
    expect(nextReset(new Date("2026-12-06T20:00:00Z")).toISOString()).toBe("2026-12-07T08:00:00.000Z");
    expect(nextReset(new Date("2026-07-06T20:00:00Z")).toISOString()).toBe("2026-07-07T07:00:00.000Z");
  });
});

describe("shared counter (R8)", () => {
  it("counts every kind in one total and resets on a new Pacific day", async () => {
    const t = new Date("2026-12-06T18:00:00Z");
    await recordRequest("research", t);
    await recordRequest("drafting", t);
    await recordRequest("profile", t);
    expect(await loadUsage(t)).toMatchObject({ requests: 3, byKind: { research: 1, drafting: 1, profile: 1 } });
    expect((await loadUsage(new Date("2026-12-07T09:00:00Z"))).requests).toBe(0);
  });

  it("cleans the budget", () => {
    expect(cleanBudget("15")).toBe(15);
    expect(cleanBudget(0)).toBe(1);
    expect(cleanBudget(5000)).toBe(1000);
    expect(cleanBudget("abc")).toBe(20);
  });

  it("estimates research and drafting with today's usage", async () => {
    const t = new Date("2026-12-06T18:00:00Z");
    for (let i = 0; i < 3; i++) await recordRequest("profile", t);
    const input = { companies: 25, contactsToDraft: 40 };
    const e = await estimate(input, t);
    expect(e).toEqual({ research: 7, drafting: 8, usedToday: 3, budget: 20, left: 17, exhausted: false, researchFits: true });
    expect(estimateText(e, input)).toEqual([
      "Research: about 7 requests (25 companies, 4 per request). Slow answers or rejected facts add requests: each retry counts.",
      "Drafting these 40 contacts later (M6): about 8 requests (estimate).",
      "Used today: 3 of your 20.",
    ]);
    await saveBudget(8);
    expect((await estimate(input, t)).researchFits).toBe(false);
  });
});

describe("countedGenerate", () => {
  it("counts the request and returns Gemini's answer", async () => {
    useFakeGemini([geminiReply({ a: 1 })]);
    expect(await countedGenerate("research", REQ)).toMatchObject({ ok: true, json: { a: 1 } });
    expect((await loadUsage()).byKind.research).toBe(1);
  });

  it("refuses at the budget without calling Gemini", async () => {
    await saveBudget(1);
    await recordRequest("profile");
    const g = useFakeGemini([geminiReply({})]);
    expect(await countedGenerate("research", REQ)).toMatchObject({ ok: false, kind: "budget" });
    expect(g.left()).toBe(1);
  });

  it("marks the day used up on a daily-limit 429, and stops asking", async () => {
    const g = useFakeGemini([dailyLimitReply(), geminiReply({})]);
    expect(await countedGenerate("research", REQ)).toMatchObject({ ok: false, kind: "daily_limit" });
    expect((await loadUsage()).exhausted).toBe(true);
    expect(await countedGenerate("research", REQ)).toMatchObject({ ok: false, kind: "daily_limit" });
    expect(g.left()).toBe(1);
  });

  it("learns the limit from the refusal and stops below it on later days", async () => {
    const day1 = () => new Date("2026-12-07T02:00:00Z");
    for (let i = 0; i < 18; i++) await recordRequest("drafting", day1());
    useFakeGemini([dailyLimitReply()]);
    expect(await countedGenerate("drafting", REQ, { now: day1 })).toMatchObject({ ok: false, kind: "daily_limit" });
    expect(await loadLearnedLimit()).toEqual({ accepted: 18, day: "2026-12-06" });
    expect(await loadBudget()).toBe(17);
    const day2 = () => new Date("2026-12-08T02:00:00Z");
    for (let i = 0; i < 17; i++) await recordRequest("drafting", day2());
    const g = useFakeGemini([geminiReply({})]);
    expect(await countedGenerate("drafting", REQ, { now: day2 })).toMatchObject({ ok: false, kind: "budget" });
    expect(g.left()).toBe(1);
    await forgetLearnedLimit();
    expect(await loadBudget()).toBe(20);
  });

  it("keeps the lower of the setting and the learned limit", () => {
    expect(effectiveBudget(20, null)).toBe(20);
    expect(effectiveBudget(10, { accepted: 18, day: "d" })).toBe(10);
    expect(effectiveBudget(20, { accepted: 1, day: "d" })).toBe(1);
  });

  it("counts a retried request twice, as Gemini does", async () => {
    useFakeGemini([new Response("down", { status: 503 }), geminiReply({ a: 1 })]);
    expect(await countedGenerate("research", REQ)).toMatchObject({ ok: true });
    expect((await loadUsage()).requests).toBe(2);
  });

  it("a per-minute 429 stays rate_limited", async () => {
    useFakeGemini([new Response('{"error":{"status":"RESOURCE_EXHAUSTED","message":"per minute"}}', { status: 429 })]);
    expect(await countedGenerate("research", REQ)).toMatchObject({ ok: false, kind: "rate_limited" });
  });

  it("can count without enforcing the budget (resume reading)", async () => {
    await saveBudget(1);
    await recordRequest("research");
    useFakeGemini([geminiReply({ ok: 1 })]);
    expect(await countedGenerate("profile", REQ, { enforceBudget: false })).toMatchObject({ ok: true });
    expect((await loadUsage()).requests).toBe(2);
  });
});
