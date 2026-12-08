/**
 * The run summary line shared by research and drafting: how many Gemini
 * requests a run used, why, which model, and how long each took.
 */
import type { RequestCounts, RequestReason, RequestTiming } from "./researchSummary";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const REQUEST_REASONS: [RequestReason, (n: number) => string][] = [
  ["batch", (n) => plural(n, "batch", "batches")],
  ["split", (n) => `${n} after a timeout split a batch`],
  ["shorter", (n) => `${n} with shorter text after a timeout`],
  ["single", (n) => `${n} company by company after an unusable answer`],
  ["strict", (n) => `${n} stricter ${n === 1 ? "retry" : "retries"} after all facts were dropped`],
  ["wait", (n) => `${n} after waiting out a per-minute limit`],
  ["rewrite", (n) => `${n} to rewrite personal lines that failed the check`],
];

/** Drafting retries a timed-out contact on flash-lite (D11) and goes contact by contact. */
const DRAFTING_REASONS: [RequestReason, (n: number) => string][] = REQUEST_REASONS.map(([k, f]): [RequestReason, (n: number) => string] =>
  k === "single" ? [k, (n) => `${n} contact by contact after an unusable answer`] : k === "shorter" ? [k, (n) => `${n} retried on flash-lite after a timeout`] : [k, f],
);

const duration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};
const RESULT_WORDS: Record<string, string> = { timeout: "timed out", too_long: "answer too long", bad_reply: "unusable answer", safety: "blocked", rate_limited: "per-minute limit", daily_limit: "daily limit" };

/**
 * "Gemini requests this run: 3 (1 batch, 2 after a timeout split a batch).
 * Model: gemini-3.5-flash-lite. Times: 3 min 30 s (timed out); 48 s; 41 s."
 */
export function requestsLine(r: { requests: RequestCounts; timings: readonly RequestTiming[] }, kind: "research" | "drafting" = "research"): string | null {
  const total = Object.values(r.requests).reduce((a, b) => a + (b ?? 0), 0);
  if (total === 0) return null;
  const words = kind === "drafting" ? DRAFTING_REASONS : REQUEST_REASONS;
  const parts = words.filter(([k]) => r.requests[k]).map(([k, f]) => f(r.requests[k]!));
  let line = `Gemini requests this run: ${total} (${parts.join(", ")}).`;
  const models = [...new Set(r.timings.map((t) => t.model).filter(Boolean))];
  if (models.length) line += ` Model: ${models.join(", ")}.`;
  if (r.timings.length) line += ` Times: ${r.timings.map((t) => (t.result === "ok" ? duration(t.ms) : `${duration(t.ms)} (${RESULT_WORDS[t.result] ?? t.result})`)).join("; ")}.`;
  return line;
}

