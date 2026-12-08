import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { connectSender } from "@/utils/connection";
import { sendDraftTest } from "@/utils/draftTest";
import { CODE, fakeTransport, status } from "./fakeSender";

beforeEach(async () => {
  fakeBrowser.reset();
  fakeTransport([]);
  await connectSender({ code: CODE });
});

describe("Send a test to myself (sender 1.11.0)", () => {
  it("sends the finished email to the sender's owner", async () => {
    const t = fakeTransport([{ ok: true, data: status({ version: "1.11.0" }) }, { ok: true, data: { sentAt: "x", to: "j***@gmail.com" } }]);
    expect(await sendDraftTest("Hi", "Hi Ann,\n\nBody\n\nOpt out line", "Opt out line")).toEqual({ ok: true, to: "j***@gmail.com" });
    expect(t.calls[1]!.body).toMatchObject({ action: "sendTestEmail", payload: { subject: "Hi", body: "Hi Ann,\n\nBody\n\nOpt out line", optOutLine: "Opt out line" } });
  });

  it("an older sender would send its fixed test instead: asks for the update, sends nothing", async () => {
    const t = fakeTransport([{ ok: true, data: status({ version: "1.10.0" }) }]);
    expect(await sendDraftTest("Hi", "Body", "")).toEqual({ ok: false, message: "Your sender needs an update to send a test of this email.", update: true });
    expect(t.calls.map((c) => c.body?.action)).toEqual(["getStatus"]);
  });

  it("a refused draft says so in words", async () => {
    fakeTransport([{ ok: true, data: status({ version: "1.11.0" }) }, { ok: false, error: "invalid_test_email" }]);
    expect(await sendDraftTest("=x", "Body", "")).toEqual({ ok: false, message: "Your sender refused this text." });
  });
});
