import { describe, expect, it } from "vitest";
import type { Draft } from "@/utils/draftStore";
import { companyStatus, timeLeft, writeSummary } from "@/utils/writeProgress";

const d = (over: Partial<Draft>) => ({ id: "x", mode: "template", state: "drafted", subject: "s", text: "t", edited: false, ...over }) as Draft;
const base = { drafts: [], writing: false, running: true };

describe("Write step status per company (UX redesign §11.1)", () => {
  it("follows the run: reading, checking facts, checked, website didn't load, no facts", () => {
    expect(companyStatus({ ...base, event: { key: "a", stage: "reading" } }).text).toBe("Reading website");
    expect(companyStatus({ ...base, event: { key: "a", stage: "summarising" } }).text).toBe("Checking facts");
    expect(companyStatus({ ...base, event: { key: "a", stage: "done" } }).text).toBe("Facts checked");
    expect(companyStatus({ ...base, event: { key: "a", stage: "failed" } }).text).toBe("Website didn't load");
    expect(companyStatus({ ...base, event: { key: "a", stage: "none" } }).text).toBe("No facts found: template used");
    expect(companyStatus(base).text).toBe("Waiting");
  });
  it("then from the drafts: writing, ready, template used, couldn't write, skipped", () => {
    expect(companyStatus({ ...base, drafts: [d({ state: "pending", mode: "ai" })], writing: true }).text).toBe("Writing");
    expect(companyStatus({ ...base, drafts: [d({ mode: "ai" })] }).text).toBe("Ready");
    expect(companyStatus({ ...base, drafts: [d({ personalLine: "I saw…", templateReason: "chosen" })] }).text).toBe("Ready");
    expect(companyStatus({ ...base, drafts: [d({ templateReason: "none" })] }).text).toBe("No facts found: template used");
    expect(companyStatus({ ...base, drafts: [d({ mode: "ai", state: "failed" })] }).text).toBe("Couldn't write it");
    expect(companyStatus({ ...base, drafts: [d({ state: "skipped" })] }).text).toBe("Skipped");
    expect(companyStatus({ ...base, running: false, drafts: [d({ state: "pending", mode: "ai" })] }).text).toBe("Not written yet");
  });
});

describe("time left and the summary", () => {
  it("estimates from the pace so far", () => {
    expect(timeLeft(0, 0, 10, 5_000)).toBeNull();
    expect(timeLeft(0, 2, 10, 40_000)).toBe("about 3 min left");
    expect(timeLeft(0, 9, 10, 90_000)).toBe("less than a minute left");
  });
  it("says what's ready in plain words", () => {
    expect(writeSummary([d({ mode: "ai" }), d({ personalLine: "x" }), d({ templateReason: "none" }), d({ templateReason: "chosen" })])).toBe("4 emails ready: 2 with a personal line, 2 template only (1 with no facts found).");
    expect(writeSummary([d({ templateReason: "none" }), d({ mode: "ai", state: "failed" })])).toBe("1 email ready: 1 template only (no facts found). 1 email not ready: see the companies marked below.");
  });
});
