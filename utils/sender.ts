/**
 * Calls the user's own Apps Script sender (M3 design §1.3, §1.4).
 *
 * POSTs text/plain JSON, so it stays a CORS "simple request": Apps Script
 * answers through a redirect to script.googleusercontent.com with
 * Access-Control-Allow-Origin: *, which an extension page can read without
 * host permissions. Google's own error pages carry no CORS header and
 * surface as a bare TypeError, so a no-cors probe tells "offline" apart from
 * "Google answered with a page we can't read".
 *
 * The secret only ever travels in the POST body to a validated /exec URL and
 * is never logged (NFR12). Replies are data, never instructions (NFR15).
 */
import { type Connection, isValidSecret, isValidWebAppUrl } from "@/shared/connection";
import type { AddExclusionResult, AddToQueueResult, CheckContactsResult, PushSettingsResult, SenderStatus, TestEmailResult } from "@/shared/types";

export interface ActionData {
  getStatus: SenderStatus;
  pushSettings: PushSettingsResult;
  sendTestEmail: TestEmailResult;
  checkContacts: CheckContactsResult;
  addExclusion: AddExclusionResult;
  addToQueue: AddToQueueResult;
}
export type SenderAction = keyof ActionData;

export type SenderErrorKind =
  | "invalid_connection"
  | "offline"
  | "unreadable"
  | "timeout"
  | "unauthorized"
  | "busy"
  | "needs_update"
  | "internal_error"
  | "cap_reached"
  | "test_limit_reached"
  | "send_failed"
  | "no_owner_email"
  | "invalid_settings"
  | "needs_authorization"
  | "invalid_exclusion"
  | "other";

export interface SenderError {
  kind: SenderErrorKind;
  message: string;
  /** Steps to check, in order (only for "unreadable"). */
  checklist?: string[];
}

export type SenderResult<T> = { ok: true; data: T } | { ok: false; error: SenderError };

/**
 * How long each action may take. A test email waits longer: Apps Script can
 * take well over 20 s on a cold start plus the send, and a timed-out test
 * email may still have gone out (it is never retried, §1.3).
 */
export const TIMEOUTS_MS: Readonly<Record<SenderAction, number>> = {
  getStatus: 20_000,
  pushSettings: 20_000,
  sendTestEmail: 60_000,
  checkContacts: 30_000,
  addExclusion: 20_000,
  addToQueue: 45_000,
};

/** Swappable in tests; production uses the real fetch and timers. */
export const transport = {
  fetch: (input: string, init?: RequestInit): Promise<Response> => globalThis.fetch(input, init),
  sleep: (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)),
  timeoutMs: { ...TIMEOUTS_MS } as Record<SenderAction, number>,
};

/**
 * These repeat safely (addExclusion is idempotent; addToQueue reports ids
 * it already has as duplicates and never adds them twice); sendTestEmail is
 * never retried (§1.3).
 */
const RETRY_DELAYS_MS: Record<SenderAction, readonly number[]> = {
  getStatus: [2_000, 5_000],
  pushSettings: [2_000, 5_000],
  sendTestEmail: [],
  checkContacts: [2_000, 5_000],
  addExclusion: [2_000, 5_000],
  addToQueue: [2_000, 5_000],
};
const BUSY_RETRY_MS = 3_000;

export const UNREADABLE_CHECKLIST: readonly string[] = [
  "In Apps Script → Deploy → Manage deployments, the web app is active and Who has access is Anyone.",
  "The link is that deployment's /exec link. If you made a new deployment, put its URL in the Settings tab (row WEBAPP_URL) and copy a new connection code with Striker → Generate new secret.",
  "If you updated the sender, open the Sheet → Striker → Set up / repair and allow access again.",
];

const MESSAGES: Record<Exclude<SenderErrorKind, "other" | "timeout">, string> = {
  invalid_connection: "That isn't a Striker connection code.",
  offline: "Couldn't reach Google. Check your connection and try again.",
  unreadable: "Google answered, but not with your sender's reply. Check, in this order:",
  unauthorized: "The secret doesn't match. If you generated a new one, paste the new connection code.",
  busy: "The sender is busy, try again in a minute.",
  needs_update: "Your sender is older than this extension. Update it.",
  internal_error: "The sender hit an error. Open the Sheet → Striker → Show status.",
  cap_reached: "Today's sending limit is reached, so no test email can go out. Try again tomorrow.",
  test_limit_reached: "You've already sent 3 test emails today. Try again tomorrow.",
  send_failed:
    "Gmail reported an error, and the email may or may not have gone out. Check your inbox and Gmail Sent before trying again.",
  no_owner_email:
    "Your sender couldn't read your Google account's address. In the Sheet, run Striker → Set up / repair and allow access, then try again.",
  invalid_settings: "Your sender didn't accept these settings.",
  needs_authorization:
    "Your sender needs a Google permission you haven't granted yet. Open the Sheet → Striker → Set up / repair and allow access, then try again.",
  invalid_exclusion: "Enter a full email address, or @ and a domain (for example @example.com).",
};

const API_ERRORS: Record<string, SenderErrorKind> = {
  unauthorized: "unauthorized",
  busy: "busy",
  unknown_action: "needs_update",
  internal_error: "internal_error",
  cap_reached: "cap_reached",
  test_limit_reached: "test_limit_reached",
  send_failed: "send_failed",
  no_owner_email: "no_owner_email",
  invalid_settings: "invalid_settings",
  needs_authorization: "needs_authorization",
  invalid_exclusion: "invalid_exclusion",
};

/** The timeout message names the wait that actually applied. */
export function timeoutError(action: SenderAction): SenderError {
  const seconds = Math.round(TIMEOUTS_MS[action] / 1000);
  const message =
    action === "sendTestEmail"
      ? `Your sender didn't answer within ${seconds} seconds. The test email may still have gone out: check your inbox before sending another.`
      : `Your sender didn't answer within ${seconds} seconds. Try again in a minute.`;
  return { kind: "timeout", message };
}

export function senderError(kind: SenderErrorKind, code?: string): SenderError {
  if (kind === "timeout") return timeoutError("getStatus");
  if (kind === "other") return { kind, message: `Your sender answered with an error (${code ?? "unknown"}).` };
  if (kind === "unreadable") return { kind, message: MESSAGES.unreadable, checklist: [...UNREADABLE_CHECKLIST] };
  return { kind, message: MESSAGES[kind] };
}

type Attempt = { kind: "reply"; value: unknown } | { kind: "network" } | { kind: "timeout" } | { kind: "not_json" };

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response | "network" | "timeout"> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await transport.fetch(url, { ...init, signal: controller.signal });
  } catch {
    return timedOut ? "timeout" : "network";
  } finally {
    clearTimeout(timer);
  }
}

async function attempt(url: string, body: string, timeoutMs: number): Promise<Attempt> {
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body,
    redirect: "follow",
    credentials: "omit",
  }, timeoutMs);
  if (res === "network" || res === "timeout") return { kind: res };
  let text: string;
  try {
    text = await res.text();
  } catch {
    return { kind: "network" };
  }
  try {
    return { kind: "reply", value: JSON.parse(text) };
  } catch {
    return { kind: "not_json" };
  }
}

/** True when Google is reachable at all (an opaque reply is enough; nothing is read). */
async function reachable(url: string): Promise<boolean> {
  const res = await fetchWithTimeout(url, { method: "GET", mode: "no-cors", credentials: "omit" }, transport.timeoutMs.getStatus);
  return res !== "network" && res !== "timeout";
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Calls one sender action. Never throws. */
export async function callSender<A extends SenderAction>(
  connection: Connection,
  action: A,
  payload?: unknown,
): Promise<SenderResult<ActionData[A]>> {
  if (!isValidWebAppUrl(connection.url) || !isValidSecret(connection.secret)) {
    return { ok: false, error: senderError("invalid_connection") };
  }
  const body = JSON.stringify(
    payload === undefined
      ? { secret: connection.secret, action }
      : { secret: connection.secret, action, payload },
  );
  const delays = RETRY_DELAYS_MS[action];
  const retryable = delays.length > 0;
  let busyRetried = false;

  for (let i = 0; ; i++) {
    const r = await attempt(connection.url, body, transport.timeoutMs[action]);
    if (r.kind === "reply") {
      const reply = r.value;
      if (!isRecord(reply) || typeof reply.ok !== "boolean") return { ok: false, error: senderError("unreadable") };
      if (reply.ok) return { ok: true, data: reply.data as ActionData[A] };
      const code = typeof reply.error === "string" ? reply.error : "unknown";
      if (code === "busy" && retryable && !busyRetried) {
        busyRetried = true;
        await transport.sleep(BUSY_RETRY_MS);
        i--; // the busy retry doesn't use up a network retry
        continue;
      }
      return { ok: false, error: senderError(API_ERRORS[code] ?? "other", code) };
    }
    if (r.kind === "not_json") return { ok: false, error: senderError("unreadable") };
    if (i < delays.length) {
      await transport.sleep(delays[i] ?? 0);
      continue;
    }
    if (r.kind === "timeout") return { ok: false, error: timeoutError(action) };
    return { ok: false, error: senderError((await reachable(connection.url)) ? "unreadable" : "offline") };
  }
}
