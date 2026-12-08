import { describe, expect, it } from "vitest";
import type { Draft } from "@/utils/draftStore";
import { emptyReviewReasons } from "@/utils/reviewSummary";

const d = (over: Partial<Draft>) => ({ id: Math.random().toString(), state: "drafted", ...over }) as Draft;

describe("why Review has nothing to approve (bug fix 9 Dec 2026)", () => {
  it("says how many, why and how to fix, most fixable first", () => {
    const r = emptyReviewReasons([
      d({ state: "skipped", note: "Skipped by you." }),
      d({ state: "skipped", missing: "first_name" }),
      d({ state: "skipped", missing: "first_name" }),
      d({ state: "skipped", missing: "company" }),
      d({ state: "needs_template" }),
      d({ state: "pending" }),
      d({ state: "queued" }),
    ]);
    expect(r.map((x) => [x.count, x.action])).toEqual([
      [2, "hello_all"],
      [1, "fix_below"],
      [1, "write"],
      [1, "prepare"],
      [1, "include_again"],
      [1, "send"],
    ]);
    expect(r[0]!.why).toBe("2 emails have no first name in your list, and your template greets by name.");
    expect(r[0]!.fix).toBe("Type each name below, or start them with “Hello,”.");
    expect(r[1]!.why).toBe("1 email has no company in your list, and your template uses it.");
  });

  it("nothing to explain when there are no drafts", () => {
    expect(emptyReviewReasons([])).toEqual([]);
  });
});
