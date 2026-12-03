/**
 * "Test key": one harmless Gemini API call that lists a single model. It
 * sends no user data and uses no generation quota. The key travels only in
 * the x-goog-api-key header (never in the URL); "AIza" and "AQ." keys use
 * the same header and endpoint. Neither the key nor Google's reply text is
 * shown or logged (NFR12): replies map to fixed messages.
 *
 * Google answers extension origins with CORS headers and allows
 * x-goog-api-key in the preflight (checked 3 Dec 2026), so no host
 * permission is needed. When fetch still fails, a no-cors probe tells
 * "offline" apart from "something in the browser blocks the reply".
 */
import { cleanGeminiKey, hasUnusualKeyCharacters } from "./settings";

export const GEMINI_ORIGIN = "https://generativelanguage.googleapis.com";
export const GEMINI_TEST_URL = `${GEMINI_ORIGIN}/v1beta/models?pageSize=1`;

export type KeyTestKind = "empty" | "bad_characters" | "invalid" | "forbidden" | "rate_limited" | "offline" | "blocked" | "timeout" | "other";
export type KeyTestResult = { ok: true; message: string } | { ok: false; kind: KeyTestKind; message: string };

/** Swappable in tests. */
export const geminiTransport = {
  fetch: (input: string, init?: RequestInit): Promise<Response> => globalThis.fetch(input, init),
  timeoutMs: 15_000,
};

const MESSAGES: Record<KeyTestKind, string> = {
  empty: "Enter a key first.",
  bad_characters:
    "The key contains a character that can't be part of an API key, so the browser won't send it. Delete the key, copy it again from Google AI Studio with its copy button, and paste it.",
  invalid: "Google rejected this key. Check that you copied the whole key, or create a new one in Google AI Studio.",
  forbidden:
    "Google recognised the key but won't let it use the Gemini API. In Google AI Studio, check the key's project and restrictions.",
  rate_limited: "Google accepted the key but is rate-limiting it right now. Try again in a minute.",
  offline: "Couldn't reach Google. Check your connection and try again.",
  blocked:
    "Google is reachable, but the browser blocked its reply. Another extension (an ad or privacy blocker) or a network filter may be blocking generativelanguage.googleapis.com. Allow it there and try again.",
  timeout: "Google didn't answer within 15 seconds. Try again.",
  other: "Google answered with an error. Try again later.",
};

const fail = (kind: KeyTestKind, message = MESSAGES[kind]): KeyTestResult => ({ ok: false, kind, message });

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response | "error" | "timeout"> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, geminiTransport.timeoutMs);
  try {
    return await geminiTransport.fetch(url, { ...init, signal: controller.signal });
  } catch {
    return timedOut ? "timeout" : "error";
  } finally {
    clearTimeout(timer);
  }
}

export async function testGeminiKey(key: string): Promise<KeyTestResult> {
  const k = cleanGeminiKey(key);
  if (k === "") return fail("empty");
  // A header value outside printable ASCII makes fetch throw before sending.
  if (hasUnusualKeyCharacters(k)) return fail("bad_characters");
  const res = await fetchWithTimeout(GEMINI_TEST_URL, {
    method: "GET",
    headers: { "x-goog-api-key": k },
    credentials: "omit",
  });
  if (res === "timeout") return fail("timeout");
  if (res === "error") {
    const probe = await fetchWithTimeout(`${GEMINI_ORIGIN}/`, { method: "GET", mode: "no-cors", credentials: "omit" });
    return fail(probe === "error" || probe === "timeout" ? "offline" : "blocked");
  }
  if (res.ok) return { ok: true, message: "The key works." };
  if (res.status === 429) return fail("rate_limited");
  if (res.status === 400 || res.status === 401) return fail("invalid");
  if (res.status === 403) return fail("forbidden");
  return fail("other", `Google answered with an error (HTTP ${res.status}). Try again later.`);
}
