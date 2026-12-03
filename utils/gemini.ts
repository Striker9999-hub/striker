/**
 * "Test key": one harmless Gemini API call that lists a single model. It
 * sends no user data and uses no generation quota. The key travels only in
 * the x-goog-api-key header (never in the URL), and neither the key nor
 * Google's reply text is shown or logged (NFR12): replies map to fixed
 * messages.
 */
export const GEMINI_TEST_URL = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1";

export type KeyTestResult =
  | { ok: true; message: string }
  | { ok: false; kind: "empty" | "invalid" | "forbidden" | "rate_limited" | "offline" | "timeout" | "other"; message: string };

/** Swappable in tests. */
export const geminiTransport = {
  fetch: (input: string, init?: RequestInit): Promise<Response> => globalThis.fetch(input, init),
  timeoutMs: 15_000,
};

export async function testGeminiKey(key: string): Promise<KeyTestResult> {
  const k = key.trim();
  if (k === "") return { ok: false, kind: "empty", message: "Enter a key first." };
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, geminiTransport.timeoutMs);
  let res: Response;
  try {
    res = await geminiTransport.fetch(GEMINI_TEST_URL, {
      method: "GET",
      headers: { "x-goog-api-key": k },
      credentials: "omit",
      signal: controller.signal,
    });
  } catch {
    return timedOut
      ? { ok: false, kind: "timeout", message: "Google didn't answer within 15 seconds. Try again." }
      : { ok: false, kind: "offline", message: "Couldn't reach Google. Check your connection and try again." };
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) return { ok: true, message: "The key works." };
  if (res.status === 429) {
    return { ok: false, kind: "rate_limited", message: "Google accepted the key but is rate-limiting it right now. Try again in a minute." };
  }
  if (res.status === 400 || res.status === 401) {
    return { ok: false, kind: "invalid", message: "Google rejected this key. Check that you copied the whole key, or create a new one in Google AI Studio." };
  }
  if (res.status === 403) {
    return {
      ok: false,
      kind: "forbidden",
      message: "Google recognised the key but won't let it use the Gemini API. In Google AI Studio, check the key's project and restrictions.",
    };
  }
  return { ok: false, kind: "other", message: `Google answered with an error (HTTP ${res.status}). Try again later.` };
}
