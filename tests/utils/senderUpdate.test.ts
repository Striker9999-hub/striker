import { describe, expect, it } from "vitest";
import { SENDER_VERSION } from "@/apps-script/src/version";
import { LATEST_SENDER_VERSION, SENDER_CHANGES, senderUpdateAdds, senderUpdateReady } from "@/utils/connection";

describe("the sender update banner (M11 §4.1 item 3)", () => {
  it("knows the sender bundled with this extension", () => {
    expect(LATEST_SENDER_VERSION).toBe(SENDER_VERSION);
    expect(SENDER_CHANGES.at(-1)?.version).toBe(SENDER_VERSION);
  });
  it("is ready only for an older sender, and says what updating adds", () => {
    expect(senderUpdateReady(SENDER_VERSION)).toBe(false);
    expect(senderUpdateReady("1.8.0")).toBe(true);
    expect(senderUpdateReady(undefined)).toBe(false);
    expect(senderUpdateAdds("1.8.0")).toBe("a daily range up to 70 emails, waiting out Google's daily limit instead of pausing and sending yourself a test of any email in Review");
    expect(senderUpdateAdds("1.9.0")).toBe("waiting out Google's daily limit instead of pausing and sending yourself a test of any email in Review");
    expect(senderUpdateAdds("1.7.0")).toBe("Send now, a daily range up to 70 emails, waiting out Google's daily limit instead of pausing and sending yourself a test of any email in Review");
    expect(senderUpdateAdds(SENDER_VERSION)).toBe("");
  });
});
