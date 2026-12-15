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
  removedByUser: "removed by user", // M7: Remove on the Campaign page
  resolvedNotSent: "resolved: not sent", // M7: an uncertain row the user marked not sent
  retryRequested: "retry requested", // M7: a failed row queued again; Gmail Sent is checked first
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
  /** Since 1.5.0: From display name (the signature's first line); older senders ignore it. */
  fromName?: string;
  /** Since 1.7.0: the user's opt-out line in this body; older senders ignore it (then a built-in line is needed). */
  optOutLine?: string;
  /** Since 1.14.0: "weekend" = a warm weekend note. Older senders would ignore it, so the extension never sends one to them. */
  window?: string;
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
  | "checkContacts"
  // M7 (sender 1.4.0)
  | "listQueue"
  | "getQueueItem"
  | "removeQueued"
  | "restoreQueued"
  | "editQueued"
  | "retryFailed"
  | "checkSent"
  | "resolveUncertain"
  | "recordOutcome"
  | "syncBounces"
  // Sender 1.6.0
  | "deleteCampaign"
  // Sender 1.8.0
  | "sendNow"
  | "undoSendNow"
  // Sender 1.15.0 (M11): one-click update and its undo
  | "updateSender"
  | "undoSenderUpdate"
  // Sender 1.16.0: the wizard names the user's copy of the Sheet
  | "renameSheet"
  // 1.18.0
  | "setTestMode";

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
export type IdleReason =
  | "paused"
  /** 1.10.0: Gmail refused a send for Google's own daily quota; retried automatically. */
  | "google limit"
  | "cap reached"
  | "nothing queued"
  | "outside window"
  | "waiting for gap";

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
  /** Queue rows by status; since 1.10.0 archived rows (QueueArchive) are included. */
  counts: Record<QueueStatus, number>;
  /**
   * Emails counted toward the daily cap. Since 1.10.0 over the last 24 hours
   * (rolling), before that the calendar day in the Sheet's time zone.
   */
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
  /** ALERT_EMAIL: email the owner when the sender pauses itself (since 1.4.0; missing before). */
  alertEmail?: boolean;
  /** Short hash of the sender's Google account, never the address (since 1.5.0). */
  accountId?: string;
  /** 1.10.0: when the cap frees a place again (the oldest counted send turns 24 hours old); null when not at the cap. */
  capFreesAt?: string | null;
  /** 1.10.0: Gmail refused a send for Google's daily quota; the next try is at this time. Null otherwise. */
  googleLimitUntil?: string | null;
  /** 1.10.0: the last full run of the 1-minute trigger (at least every 15 minutes while it works). */
  lastRunAt?: string | null;
  /** 1.15.0: the sender version "Undo update" goes back to; null when there's nothing to undo. */
  undoVersion?: string | null;
  /** 1.16.0: the Sheet's name and link (Settings → Your sender, the wizard). */
  sheetName?: string;
  sheetUrl?: string;
}

/** pushSettings reply: the settings read back from the Sheet after writing. */
export interface PushSettingsResult {
  settings: SendSettings;
  /** ALERT_EMAIL as the Sheet now holds it (since 1.4.0). */
  alertEmail?: boolean;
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
  /** 1.7.0: when "Not now" was marked for this address (present while set). */
  notNowAt?: string;
  /** 1.7.0: the latest time any email to this address was queued, sent or may have gone out. */
  latestAt?: string;
}

export interface CheckContactsResult {
  matches: ContactMatch[];
}

/** addExclusion reply: the stored (normalised) value and how many pending rows were skipped. */
export interface AddExclusionResult {
  value: string;
  skipped: number;
}

// ---------------------------------------------------------------------------
// M7: campaign controls and outcomes (sender 1.4.0).

/** A Queue row without its body, as listQueue returns it. */
export interface QueueItemView {
  id: string;
  campaignId: string;
  batchId: string;
  approvedAt: string;
  to: string;
  recipientTimeZone: string;
  subject: string;
  status: QueueStatus | string;
  statusReason: string;
  attempts: string;
  scheduledAt: string;
  sentAt: string;
  updatedAt: string;
  /** 1.7.0: the opt-out line this email was approved with ("" = a built-in line). */
  optOutLine?: string;
  /**
   * 1.8.0: when the user chose "Send now" for this email, while that still
   * applies (pending, and marked today in the Sheet's time zone); "" otherwise.
   */
  sendNowAt?: string;
  /** 1.14.0: "weekend" for a warm weekend note (Sat/Sun 10:00–16:00 only). */
  window?: string;
}

/** getQueueItem: one row with its body. */
export interface QueueItemFull extends QueueItemView {
  body: string;
}

/**
 * FR27 outcomes, lowest first; "bounced" is recorded by the sender or the
 * user (M7 §8). 1.7.0: "not_now" (implies replied) stops follow-ups but adds
 * no exclusion; the contact may be emailed again after a cooldown the
 * extension sets. "opted_out" stays the permanent do-not-contact.
 */
export const OUTCOMES = ["replied", "positive", "interview", "not_now", "opted_out", "bounced"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Current outcomes of one address (last action per outcome wins). */
export interface ContactOutcomes {
  /** Normalised address. */
  to: string;
  outcomes: Outcome[];
  /** Time of the latest change. */
  at: string;
  /** 1.7.0: when "not_now" was marked (present while it is set). */
  notNowAt?: string;
}

export interface ListQueueResult {
  items: QueueItemView[];
  outcomes: ContactOutcomes[];
}

export interface RecordOutcomePayload {
  to: string;
  outcome: Outcome;
  action: "add" | "remove";
  campaignId?: string;
  /** opted_out only: also add "@domain" to the do-not-contact list (C11). */
  blockDomain?: boolean;
}

export interface RecordOutcomeResult {
  outcomes: ContactOutcomes;
  /** Exclusions added (address, and "@domain" when asked). */
  excluded: string[];
  /** Pending rows skipped because of those exclusions. */
  skipped: number;
}

export interface CheckSentResult {
  found: boolean;
}

export interface SyncBouncesResult {
  /** Addresses newly recorded as bounced. */
  added: string[];
}

// ---------------------------------------------------------------------------
// Sender 1.6.0: deleting a campaign.

export interface DeleteCampaignPayload {
  campaignId: string;
  /**
   * Also forget the campaign's addresses (allow emailing them again): no
   * line is kept for them in the Contacted tab. Opt-outs and bounces stay
   * on the do-not-contact list regardless.
   */
  forgetContacts?: boolean;
}

export interface DeleteCampaignResult {
  /** Rows that were still queued or scheduled, cancelled before the delete. */
  cancelled: number;
  /** Queue rows removed. */
  removedRows: number;
  /** SendLog lines removed. */
  removedLogLines: number;
  /** Send lines of the last 7 days kept (no content) for the daily cap and the bounce pause. */
  keptLogLines: number;
  /** Addresses kept in the Contacted tab (emailed, or possibly emailed). */
  suppressed: number;
  /** Addresses that were emailed but forgotten on request. */
  forgotten: number;
  /** Every address of the campaign (normalised): what `contacts` answers for. */
  checked: string[];
  /** What the Sheet now says about those addresses, as checkContacts answers. */
  contacts: ContactMatch[];
}

// ---------------------------------------------------------------------------
// Sender 1.8.0: Send now.

/**
 * Send these waiting emails as soon as the gap allows, ignoring the
 * recipient's window, the weekday rule and the random gap. Everything else
 * still applies: the daily cap, the 5-minute minimum gap between any two
 * sends, the content and opt-out checks, the do-not-contact list, DEV_MODE
 * and the automatic pauses. Ids are taken in the Sheet's order.
 */
export interface SendNowPayload {
  ids: string[];
}

export interface SendNowResult {
  /** Ids now marked Send now (including ones that already were). */
  marked: string[];
  /** Ids left on the normal schedule because today's cap has no room for them. */
  overCap: string[];
  /** Ids that aren't waiting any more (sent, skipped, sending) or unknown. */
  notPending: string[];
  /** 1.14.0: weekend notes, which go only Sat/Sun 10:00–16:00 (older senders omit it). */
  weekendOnly?: string[];
  /** The changed rows. */
  items: QueueItemView[];
}

export interface UndoSendNowPayload {
  ids: string[];
}

export interface UndoSendNowResult {
  /** Ids back on the normal schedule. */
  undone: string[];
  /** Ids that weren't waiting with Send now (already sent, or never marked). */
  notPending: string[];
  items: QueueItemView[];
}

/** 1.15.0 updateSender request: the bundle shipped inside the extension. */
export interface UpdateSenderInput {
  code: string;
  manifest: string;
  /** SHA-256 (hex) of bundleDigestInput(code, manifest), as the extension shipped it. */
  sha256: string;
  version: string;
}

export interface UpdateSenderResult {
  from: string;
  to: string;
}

export interface UndoSenderUpdateResult {
  /** The sender version now running again. */
  restored: string;
}

/** 1.16.0 renameSheet: renamed only while the Sheet was still "Copy of Striker". */
export interface RenameSheetResult {
  renamed: boolean;
  /** The Sheet's name now (the chosen one, or the one the user already gave it). */
  name: string;
  url: string;
}

/** 1.18.0 setTestMode: DEV_MODE as the Sheet now says. */
export interface SetTestModeResult {
  devMode: boolean;
}
