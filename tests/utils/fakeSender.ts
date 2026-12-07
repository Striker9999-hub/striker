import { vi } from "vitest";
import { formatConnectionCode } from "@/shared/connection";
import { clampSendSettings } from "@/shared/limits";
import type { SenderStatus } from "@/shared/types";
import { TIMEOUTS_MS, type SenderAction, transport } from "@/utils/sender";

export const URL = "https://script.google.com/macros/s/AKfycbTestDeployment0123456789abcdef/exec";
export const SECRET = "0123456789abcdef".repeat(4);
export const CODE = formatConnectionCode(URL, SECRET);

export function status(over: Partial<SenderStatus> = {}): SenderStatus {
  return {
    counts: { queued: 0, scheduled: 0, sending: 0, sent: 0, failed: 0, skipped: 0, uncertain: 0 },
    sentToday: 0,
    dailyCap: 40,
    paused: false,
    pauseReason: null,
    nextSendAt: null,
    devMode: true,
    idleReason: "nothing queued",
    window: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", timeZone: "Europe/London" },
    version: "1.1.1",
    needsAuthorization: false,
    sheetTimeZone: "Europe/London",
    settings: clampSendSettings(),
    allowlistCount: 1,
    ...over,
  };
}

export type Reply = unknown | Error | "hang" | { text: string };

/**
 * Replaces the transport: each POST takes the next reply (JSON value,
 * Error → rejected fetch, "hang" → never answers, {text} → raw body).
 * `probe` decides whether the no-cors probe reaches Google.
 */
export function fakeTransport(replies: Reply[], opts: { probe?: boolean } = {}) {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> | null }[] = [];
  const sleeps: number[] = [];
  const probes: string[] = [];
  transport.timeoutMs = Object.fromEntries(Object.keys(TIMEOUTS_MS).map((k) => [k, 20])) as Record<SenderAction, number>;
  transport.sleep = vi.fn(async (ms: number) => void sleeps.push(ms));
  transport.fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.mode === "no-cors") {
      probes.push(url);
      if (opts.probe === false) throw new TypeError("Failed to fetch");
      return new Response(null, { status: 200 });
    }
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    const reply = replies.length ? replies.shift() : { ok: true, data: status() };
    if (reply instanceof Error) throw reply;
    if (reply === "hang") {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    }
    if (typeof reply === "object" && reply !== null && "text" in reply) return new Response((reply as { text: string }).text);
    return new Response(JSON.stringify(reply), { headers: { "Content-Type": "application/json" } });
  });
  return { calls, sleeps, probes, replies };
}
