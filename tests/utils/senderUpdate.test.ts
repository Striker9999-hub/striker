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
    expect(senderUpdateAdds("1.8.0")).toBe("a daily range up to 70 emails, waiting out Google's daily limit instead of pausing, sending yourself a test of any email in Review, sending without the opt-out line, saving an edited email without its opt-out line, warm weekend notes, one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.10.0")).toBe("sending yourself a test of any email in Review, sending without the opt-out line, saving an edited email without its opt-out line, warm weekend notes, one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.11.0")).toBe("sending without the opt-out line, saving an edited email without its opt-out line, warm weekend notes, one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.12.0")).toBe("saving an edited email without its opt-out line, warm weekend notes, one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.13.0")).toBe("warm weekend notes, one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.14.0")).toBe("one-click sender updates, naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.15.1")).toBe("naming your Sheet in the setup wizard, help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.16.0")).toBe("help turning on the Google setting Set up needs and the Test mode switch in Settings");
    expect(senderUpdateAdds("1.17.0")).toBe("the Test mode switch in Settings");
    expect(senderUpdateAdds(SENDER_VERSION)).toBe("");
  });
});
