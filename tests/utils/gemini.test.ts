import { afterEach, describe, expect, it } from "vitest";
import { GEMINI_TEST_URL, geminiTransport, testGeminiKey } from "@/utils/gemini";

const KEY = `AQ.Ab${"z".repeat(48)}`;
const realFetch = geminiTransport.fetch;
afterEach(() => {
  geminiTransport.fetch = realFetch;
  geminiTransport.timeoutMs = 15_000;
});

function reply(status: number, body: unknown = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  geminiTransport.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return calls;
}

describe("testGeminiKey", () => {
  it("makes one model-list call with the key in a header, never the URL", async () => {
    const calls = reply(200, { models: [] });
    expect(await testGeminiKey(`  ${KEY} `)).toEqual({ ok: true, message: "The key works." });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(GEMINI_TEST_URL);
    expect(calls[0]!.url).not.toContain(KEY);
    expect(calls[0]!.init).toMatchObject({ method: "GET", credentials: "omit", headers: { "x-goog-api-key": KEY } });
  });

  it("maps Google's answers to fixed messages that never echo the reply or the key", async () => {
    const leak = { error: { message: `bad key ${KEY}` } };
    for (const [status, kind] of [
      [400, "invalid"],
      [401, "invalid"],
      [403, "forbidden"],
      [429, "rate_limited"],
      [500, "other"],
    ] as const) {
      reply(status, leak);
      const r = await testGeminiKey(KEY);
      expect(r).toMatchObject({ ok: false, kind });
      expect(r.message).not.toContain(KEY);
      expect(r.message).not.toContain("bad key");
    }
  });

  it("handles an empty key, offline and timeout without calling twice", async () => {
    const calls = reply(200);
    expect(await testGeminiKey("  ")).toMatchObject({ ok: false, kind: "empty" });
    expect(calls).toHaveLength(0);
    geminiTransport.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await testGeminiKey(KEY)).toMatchObject({ ok: false, kind: "offline" });
    geminiTransport.timeoutMs = 10;
    geminiTransport.fetch = (_url, init) =>
      new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("a", "AbortError"))));
    expect(await testGeminiKey(KEY)).toMatchObject({ ok: false, kind: "timeout" });
  });

  it("tells a browser block apart from being offline", async () => {
    const seen: string[] = [];
    geminiTransport.fetch = async (url, init) => {
      seen.push(`${init?.mode ?? "cors"} ${url}`);
      if (init?.mode === "no-cors") return new Response(null, { status: 200 });
      throw new TypeError("Failed to fetch");
    };
    const r = await testGeminiKey(KEY);
    expect(r).toMatchObject({ ok: false, kind: "blocked" });
    expect(r.message).toMatch(/generativelanguage\.googleapis\.com/);
    expect(seen).toEqual([`cors ${GEMINI_TEST_URL}`, "no-cors https://generativelanguage.googleapis.com/"]);
    expect(seen.join(" ")).not.toContain(KEY);
  });

  it("drops invisible characters from a pasted key and refuses other unusual ones before calling", async () => {
    const calls = reply(200, { models: [] });
    expect(await testGeminiKey(`\uFEFF${KEY}\u200B`)).toMatchObject({ ok: true });
    expect(calls[0]!.init).toMatchObject({ headers: { "x-goog-api-key": KEY } });
    for (const bad of [`${KEY}…`, `${KEY}é`, `AQ.Ab\u00A0${"z".repeat(40)}`]) {
      const r = await testGeminiKey(bad);
      expect(r).toMatchObject({ ok: false, kind: "bad_characters" });
      expect(r.message).not.toContain(KEY);
    }
    expect(calls).toHaveLength(1);
  });
});
