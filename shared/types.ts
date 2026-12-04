/** Types and constants shared by the extension and the Apps Script sender. */
import type { SendSettings } from "./limits";

export const QUEUE_STATUSES = [
  "queued", // approved and waiting (FR19)
  "scheduled", // the row the sender will send next
  "sending", // handed to Gmail; outcome not yet recorded
  "sent", // accepted by Google (not proof of inbox delivery)
  "failed", // permanent error, or temporary errors exhausted retries
  "skipped", // not sent on purpose; see statusReason
  "uncertain", // may or may not have gone out; held, never retried blindly (NFR09)
] as const;

export type QueueStatus = (typeof QUEUE_STATUSES)[number];

export const STATUS_REASONS = {
  notInDevAllowlist: "skipped: not in dev allowlist",
  excluded: "excluded",
  missingOptOut: "missing opt-out line",
  cancelled: "cancelled",
  invalidRecipient: "invalid recipient",
  retriesExhausted: "temporary errors: retries exhausted",
  unknownError: "unknown send error",
  stuckSending: "interrupted while sending; not found in Sent",
  contentChanged: "content_changed", // subject/body no longer match what was approved
  sheetsError: "sheets_error_value", // subject/body is a Sheets error such as #ERROR!
} as const;

export type StatusReason = (typeof STATUS_REASONS)[keyof typeof STATUS_REASONS];

export type PauseReason = "user" | "quota" | "auth" | "bounces";

/** One approved email as sent by the extension in `addToQueue`. */
export interface QueueItemInput {
  id: string;
  campaignId: string;
  to: string;
  subject: string;
  body: string;
  recipientTimeZone?: string;
}

export interface AddToQueuePayload {
  batchId: string;
  /** ISO time the user approved the batch (FR19). */
  approvedAt: string;
  items: QueueItemInput[];
}

export type ApiAction =
  | "addToQueue"
  | "pause"
  | "resume"
  | "cancel"
  | "getStatus"
  | "addExclusion"
  | "pushSettings"
  | "sendTestEmail"
  | "checkContacts";

export interface ApiRequest {
  secret: string;
  action: ApiAction;
  payload?: unknown;
}

export type ApiResponse<T = unknown> = { ok: true; data: T } | { ok: false; error: string };

export interface AddToQueueResult {
  added: number;
  duplicates: string[];
  rejected: { id: string; reason: string; message?: string }[];
}

/**
 * Why the sender will not send on its next tick; null means a send is due.
 * Checked in this order, so "paused" wins over "cap reached" and so on.
 */
export type IdleReason = "paused" | "cap reached" | "nothing queued" | "outside window" | "waiting for gap";

/**
 * The window the sender actually applies, after clamping. `timeZone` is used
 * for recipients without a known time zone (FALLBACK_TZ, else the Sheet's);
 * a recipient's own zone overrides it (FR23).
 */
export interface EffectiveWindow {
  days: number[];
  start: string;
  end: string;
  timeZone: string;
}

export interface SenderStatus {
  counts: Record<QueueStatus, number>;
  sentToday: number;
  dailyCap: number;
  paused: boolean;
  pauseReason: PauseReason | null;
  nextSendAt: string | null;
  devMode: boolean;
  idleReason: IdleReason | null;
  window: EffectiveWindow;
  /** SENDER_VERSION; missing on senders older than M3 ("needs update"). */
  version: string;
  /** The Sheet's own time zone (differs from window.timeZone when FALLBACK_TZ is set). */
  sheetTimeZone: string;
  /** Effective, already clamped settings; what "Sheet differs" compares against. */
  settings: SendSettings;
  /** Number of DEV_ALLOWLIST entries, never the addresses. */
  allowlistCount: number;
  /** True while a scope in appsscript.json isn't granted (since 1.1.1; missing on 1.1.0). */
  needsAuthorization?: boolean;
  /** Latest test email Gmail accepted (SendLog "sent"), or null (since 1.2.0; missing before). */
  lastTestEmailAt?: string | null;
}

/** pushSettings reply: the settings read back from the Sheet after writing. */
export interface PushSettingsResult {
  settings: SendSettings;
}

/** sendTestEmail reply. `to` is masked ("g•••@gmail.com"). */
export interface TestEmailResult {
  sentAt: string;
  to: string;
}

/** checkContacts: at most this many addresses per call (M4 design §5.4). */
export const CHECK_CONTACTS_MAX = 500;

export interface CheckContactsPayload {
  emails: string[];
}

/** What the Sheet holds about an address; "queued" covers queued, scheduled and sending. */
export type PriorContact = "sent" | "uncertain" | "queued";

/** Only addresses with something to report appear (since 1.3.0). */
export interface ContactMatch {
  /** Normalised (trimmed, lower-cased), as compared. */
  email: string;
  excluded?: true;
  prior?: PriorContact;
  /** sentAt of the latest sent row, else updatedAt of the row reported. */
  at?: string;
}

export interface CheckContactsResult {
  matches: ContactMatch[];
}

/** addExclusion reply: the stored (normalised) value and how many pending rows were skipped. */
export interface AddExclusionResult {
  value: string;
  skipped: number;
}
