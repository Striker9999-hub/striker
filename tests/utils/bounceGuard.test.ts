import { describe, expect, it } from "vitest";
import { bounceAccountProblem } from "@/scripts/bounceGuard.mjs";

const main = { url: "https://script.google.com/macros/s/MAIN/exec", secret: "a".repeat(64), accountId: "1111" };
const test = { url: "https://script.google.com/macros/s/TEST/exec", secret: "b".repeat(64), accountId: "2222" };

describe("bounce test guard: never from the real sending account", () => {
  it("runs only with a separate sender in a different account", () => {
    expect(bounceAccountProblem(main, test)).toBeNull();
  });
  it("refuses without a test-account sender", () => {
    expect(bounceAccountProblem(main, null)).toMatch(/needs a separate test account/);
  });
  it("refuses the same sender, or the same secret", () => {
    expect(bounceAccountProblem(main, { ...test, url: main.url })).toMatch(/same sender/);
    expect(bounceAccountProblem(main, { ...test, secret: main.secret })).toMatch(/same sender/);
  });
  it("refuses a second sender in the same account", () => {
    expect(bounceAccountProblem(main, { ...test, accountId: main.accountId })).toMatch(/same Google account/);
  });
  it("refuses when either account can't be confirmed", () => {
    expect(bounceAccountProblem(main, { ...test, accountId: undefined })).toMatch(/test-account sender doesn't report/);
    expect(bounceAccountProblem({ ...main, accountId: undefined }, test)).toMatch(/main sender doesn't report/);
  });
});
