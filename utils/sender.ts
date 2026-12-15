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
import type {
  AddExclusionResult,
  AddToQueueResult,
  CheckContactsResult,
  DeleteCampaignResult,
  CheckSentResult,
  ListQueueResult,
  PushSettingsResult,
  QueueItemFull,
  QueueItemView,
  RecordOutcomeResult,
  SendNowResult,
  SenderStatus,
  SyncBouncesResult,
  TestEmailResult,
  UndoSendNowResult,
  UndoSenderUpdateResult,
  UpdateSenderResult,
  RenameSheetResult,
  SetTestModeResult,
} from "@/shared/types";

export interface ActionData {
  getStatus: SenderStatus;
  pushSettings: PushSettingsResult;
  sendTestEmail: TestEmailResult;
  checkContacts: CheckContactsResult;
  addExclusion: AddExclusionResult;
  addToQueue: AddToQueueResult;
  // M7: controls (every sender) and campaign actions (sender 1.4.0+).
  pause: SenderStatus;
  resume: SenderStatus;
  cancel: { cancelled: number };
  listQueue: ListQueueResult;
  getQueueItem: QueueItemFull;
  removeQueued: QueueItemView;
  restoreQueued: QueueItemView;
  editQueued: QueueItemView;
  retryFailed: QueueItemView;
  checkSent: CheckSentResult;
  resolveUncertain: QueueItemView;
  recordOutcome: RecordOutcomeResult;
  syncBounces: SyncBouncesResult;
  // Sender 1.6.0.
  deleteCampaign: DeleteCampaignResult;
  // Sender 1.8.0.
  sendNow: SendNowResult;
  undoSendNow: UndoSendNowResult;
  // Sender 1.15.0 (M11).
  updateSender: UpdateSenderResult;
  undoSenderUpdate: UndoSenderUpdateResult;
  // Sender 1.16.0.
  renameSheet: RenameSheetResult;
  // Sender 1.18.0.
  setTestMode: SetTestModeResult;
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
  | "google_limit"
  | "send_failed"
  | "no_owner_email"
  | "invalid_settings"
  | "needs_authorization"
  | "invalid_exclusion"
  | "not_found"
  | "not_pending"
  | "not_restorable"
  | "excluded"
  | "not_retryable"
  | "not_uncertain"
  | "invalid_content"
  | "sending_now"
  | "paused"
  | "update_refused"
  | "other";

export interface SenderError {
  kind: SenderErrorKind;
  message: string;
  /** Steps to check, in order (only for "unreadable"). */
  checklist?: string[];
  /** The sender's own code, shown only behind "Details for support". */
  detail?: string;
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
  pause: 20_000,
  resume: 20_000,
  cancel: 20_000,
  listQueue: 30_000,
  getQueueItem: 20_000,
  removeQueued: 20_000,
  restoreQueued: 20_000,
  editQueued: 20_000,
  retryFailed: 20_000,
  checkSent: 30_000,
  resolveUncertain: 20_000,
  recordOutcome: 20_000,
  syncBounces: 45_000,
  deleteCampaign: 60_000,
  sendNow: 30_000,
  undoSendNow: 30_000,
  // Several Apps Script API calls (code, version, deployment).
  updateSender: 120_000,
  undoSenderUpdate: 120_000,
  renameSheet: 20_000,
  setTestMode: 20_000,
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
 * never retried (§1.3). M7: reads, pause and cancel repeat safely; a
 * one-row change isn't retried, because a repeat after a lost reply would
 * answer "not_pending" for a change that did happen.
 */
const RETRY_DELAYS_MS: Record<SenderAction, readonly number[]> = {
  getStatus: [2_000, 5_000],
  pushSettings: [2_000, 5_000],
  sendTestEmail: [],
  checkContacts: [2_000, 5_000],
  addExclusion: [2_000, 5_000],
  addToQueue: [2_000, 5_000],
  pause: [2_000, 5_000],
  resume: [],
  cancel: [2_000, 5_000],
  listQueue: [2_000, 5_000],
  getQueueItem: [2_000, 5_000],
  removeQueued: [],
  restoreQueued: [],
  editQueued: [],
  retryFailed: [],
  checkSent: [2_000, 5_000],
  resolveUncertain: [],
  recordOutcome: [],
  syncBounces: [2_000, 5_000],
  // A repeat after a lost reply would answer "not_found" for a delete that happened.
  deleteCampaign: [],
  // Both repeat safely: marking again keeps the mark (and counts it once); undoing again changes nothing.
  sendNow: [2_000, 5_000],
  undoSendNow: [2_000, 5_000],
  // Never repeated: the user checks the version and clicks again.
  updateSender: [],
  undoSenderUpdate: [],
  // Repeats safely: a second rename finds the Sheet already named.
  renameSheet: [2_000, 5_000],
  // Repeats safely: setting the same value again changes nothing.
  setTestMode: [2_000, 5_000],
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
  internal_error: "Something went wrong in your sender. Try again in a minute. If it keeps happening, open your Sheet → Striker → Show status to see why.",
  cap_reached: "Today's sending limit is reached, so no test email can go out. Try again tomorrow.",
  test_limit_reached: "You've already sent 3 test emails today. Try again tomorrow.",
  google_limit:
    "Google's daily email limit for your account is reached, so no test email can go out now. Queued emails continue automatically; try the test again later.",
  send_failed:
    "Gmail reported an error, and the email may or may not have gone out. Check your inbox and Gmail Sent before trying again.",
  no_owner_email:
    "Your sender couldn't read your Google account's address. In the Sheet, run Striker → Set up / repair and allow access, then try again.",
  invalid_settings: "Your sender didn't accept these settings.",
  needs_authorization:
    "Your sender needs a Google permission you haven't granted yet. Open the Sheet → Striker → Set up / repair and allow access, then try again.",
  invalid_exclusion: "Enter a full email address, or @ and a domain (for example @example.com).",
  not_found: "Your Sheet no longer has this email. Refresh the page.",
  not_pending: "This email isn't waiting any more (it may have just been sent). Refresh the page.",
  not_restorable: "Only cancelled or removed emails can be restored.",
  excluded: "This address is on your do-not-contact list, so it can't be restored.",
  not_retryable: "Only emails that failed after temporary errors can be retried.",
  not_uncertain: "This email no longer needs checking. Refresh the page.",
  invalid_content: "Your sender refused this text.",
  sending_now: "One of this campaign's emails is being sent right now. Try again in a few minutes.",
  paused: "Sending is paused. Resume sending first, then use Send now.",
  update_refused: "Your sender wasn't updated.",
};

/** 1.15.0 updateSender and undoSenderUpdate refusals, with the fix. Nothing was changed in any of them. */
export const UPDATE_ERRORS: Record<string, string> = {
  not_enabled:
    "Turn on the Google Apps Script API setting (script.google.com/home/usersettings), then click Update again. Or update by hand with the steps below.",
  blocked: "Google didn't allow the update. Your organisation's Google admin may block this; update by hand with the steps below.",
  failed: "Google couldn't finish the update, so nothing was changed. Try again in a minute.",
  no_deployment: "Your sender couldn't find its web app deployment. Update by hand with the steps below.",
  not_a_sender: "Your Apps Script project doesn't look like a Striker sender (no Code file). Update by hand with the steps below.",
  hash_mismatch: "The update didn't pass its safety check, so nothing was changed. Reinstall the Striker extension, then try again.",
  invalid_bundle: "The update didn't pass its safety check, so nothing was changed. Reinstall the Striker extension, then try again.",
  downgrade: "Your sender is newer than this extension. Update the extension instead.",
  same_version: "Your sender is already up to date.",
  nothing_to_undo: "There's no update to undo.",
};

/** editQueued: the sender's content checks, in words (the same rules as approval). */
const CONTENT_ERRORS: Record<string, string> = {
  invalid_subject: "Write a subject on one line.",
  subject_too_long: "The subject is too long.",
  invalid_body: "Write the email.",
  body_too_long: "The email is too long.",
  sheets_error_value: "The text looks like a spreadsheet error value.",
  missing_opt_out: "Keep the opt-out line at the end of the email, or update your sender to save it without one.",
  invalid_opt_out_line: "Your sender needs updating to send emails without the opt-out line. Update it, or turn the line back on in Settings → Your email.",
  invalid_window: "Your sender doesn't know this sending window. Update it in Settings → Sender.",
  invalid_sheet_name: "Use a Sheet name of 1 to 100 characters.",
  invalid_test_mode: "Striker sent an unclear test mode change. Nothing changed.",
};

const API_ERRORS: Record<string, SenderErrorKind> = {
  unauthorized: "unauthorized",
  busy: "busy",
  unknown_action: "needs_update",
  internal_error: "internal_error",
  cap_reached: "cap_reached",
  test_limit_reached: "test_limit_reached",
  google_limit: "google_limit",
  send_failed: "send_failed",
  // 1.11.0: a test of the user's draft that fails the sender's content checks.
  invalid_test_email: "invalid_content",
  no_owner_email: "no_owner_email",
  invalid_settings: "invalid_settings",
  needs_authorization: "needs_authorization",
  invalid_exclusion: "invalid_exclusion",
  not_found: "not_found",
  not_pending: "not_pending",
  not_restorable: "not_restorable",
  excluded: "excluded",
  not_retryable: "not_retryable",
  not_uncertain: "not_uncertain",
  sending_now: "sending_now",
  paused: "paused",
  ...Object.fromEntries(Object.keys(UPDATE_ERRORS).map((c) => [c, "update_refused" as const])),
};

/** The timeout message names the wait that actually applied. */
export function timeoutError(action: SenderAction): SenderError {
  const seconds = Math.round(TIMEOUTS_MS[action] / 1000);
  const message =
    action === "sendTestEmail"
      ? `Your sender didn't answer within ${seconds} seconds. The test email may still have gone out: check your inbox before sending another.`
      : action === "deleteCampaign"
        ? `Your sender didn't answer within ${seconds} seconds. The campaign may have been deleted anyway: refresh the page before trying again.`
        : `Your sender didn't answer within ${seconds} seconds. Try again in a minute.`;
  return { kind: "timeout", message };
}

export function senderError(kind: SenderErrorKind, code?: string): SenderError {
  if (kind === "timeout") return timeoutError("getStatus");
  if (kind === "invalid_content") {
    const [c = "", ...rest] = (code ?? "").split(": ");
    return { kind, message: `${MESSAGES.invalid_content} ${CONTENT_ERRORS[c] ?? rest.join(": ") ?? ""}`.trim() };
  }
  if (kind === "update_refused") return { kind, message: UPDATE_ERRORS[code ?? ""] ?? MESSAGES.update_refused, detail: code ?? "unknown" };
  if (kind === "other") return { kind, message: "Your sender couldn't do this. Refresh the page and try again; if it keeps happening, update your sender.", detail: code ?? "unknown" };
  if (kind === "internal_error") return { kind, message: MESSAGES.internal_error, detail: code ?? "internal_error" };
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

/** editQueued content errors: a known check, or "unsafe_…: message" from the shared text checks. */
function contentCode(code: string): boolean {
  return code in CONTENT_ERRORS || /^unsafe_(subject_start|body_line_start)(: |$)/.test(code);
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
      const kind = API_ERRORS[code] ?? (contentCode(code) ? "invalid_content" : "other");
      return { ok: false, error: senderError(kind, code) };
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
