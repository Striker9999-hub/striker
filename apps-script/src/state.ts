import type { PauseReason } from "../../shared/types";
import { secretFromUuids } from "./logic/secret";

/** Script properties. Never logged (NFR12). */
const KEY = {
  secret: "SECRET",
  paused: "PAUSED",
  pauseReason: "PAUSE_REASON",
  nextSendAt: "NEXT_SEND_AT",
  bounceAckAt: "BOUNCE_ACK_AT",
  pausedAt: "PAUSED_AT",
  alertedPauseAt: "ALERTED_PAUSE_AT",
  dailySeed: "DAILY_SEED",
  nextRunAt: "NEXT_RUN_AT",
  lastRunAt: "LAST_RUN_AT",
  googleLimitUntil: "GOOGLE_LIMIT_UNTIL",
  archivedOn: "ARCHIVED_ON",
  deploymentId: "DEPLOYMENT_ID",
  undoVersionNumber: "UNDO_VERSION_NUMBER",
  undoSenderVersion: "UNDO_SENDER_VERSION",
} as const;

const PAUSE_REASONS: readonly string[] = ["user", "quota", "auth", "bounces"] satisfies PauseReason[];

function props(): GoogleAppsScript.Properties.Properties {
  return PropertiesService.getScriptProperties();
}

function readMs(key: string): number | null {
  const raw = props().getProperty(key);
  const n = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function getSecret(): string | null {
  return props().getProperty(KEY.secret);
}

export function generateSecret(): string {
  const secret = secretFromUuids(Utilities.getUuid(), Utilities.getUuid());
  props().setProperty(KEY.secret, secret);
  return secret;
}

export function isPaused(): boolean {
  return props().getProperty(KEY.paused) === "true";
}

export function getPauseReason(): PauseReason | null {
  const r = props().getProperty(KEY.pauseReason);
  return r !== null && PAUSE_REASONS.includes(r) ? (r as PauseReason) : null;
}

export function pause(reason: PauseReason): void {
  props().setProperties({ [KEY.paused]: "true", [KEY.pauseReason]: reason, [KEY.pausedAt]: String(Date.now()) });
}

/**
 * M7 C12: claims the alert for the current pause; false when it was already
 * claimed, so a pause gets at most one alert email.
 */
export function claimPauseAlert(): boolean {
  const at = props().getProperty(KEY.pausedAt);
  if (at === null || props().getProperty(KEY.alertedPauseAt) === at) return false;
  props().setProperty(KEY.alertedPauseAt, at);
  return true;
}

/** FR22: the gap restarts after a resume; bounces seen so far are acknowledged. */
export function resume(nowMs: number, nextSendAtMs: number): void {
  props().setProperties({
    [KEY.paused]: "false",
    [KEY.pauseReason]: "",
    [KEY.nextSendAt]: String(nextSendAtMs),
    [KEY.bounceAckAt]: String(nowMs),
  });
}

export function getNextSendAt(): number | null {
  return readMs(KEY.nextSendAt);
}

export function setNextSendAt(ms: number): void {
  props().setProperty(KEY.nextSendAt, String(ms));
}

export function getBounceAckAt(): number {
  return readMs(KEY.bounceAckAt) ?? 0;
}

/** 1.9.0: a random seed for the daily total, made once. */
export function getDailySeed(): string {
  const existing = props().getProperty(KEY.dailySeed);
  if (existing) return existing;
  const seed = Utilities.getUuid();
  props().setProperty(KEY.dailySeed, seed);
  return seed;
}

/**
 * 1.10.0 lighter idle check: the trigger skips its full run until this time.
 * Missing means a full run is due.
 */
export function getNextRunAt(): number | null {
  return readMs(KEY.nextRunAt);
}

/** Records a full run (the watchdog's last run) and when the next one is due; null = next minute. */
export function finishRun(nowMs: number, nextRunAtMs: number | null): void {
  props().setProperty(KEY.lastRunAt, String(nowMs));
  if (nextRunAtMs === null) props().deleteProperty(KEY.nextRunAt);
  else props().setProperty(KEY.nextRunAt, String(nextRunAtMs));
}

/** Anything that changes the queue, settings or pause state makes the next trigger run a full one. */
export function wakeNow(): void {
  props().deleteProperty(KEY.nextRunAt);
}

export function getLastRunAt(): number | null {
  return readMs(KEY.lastRunAt);
}

/** 1.10.0: Gmail refused a send for Google's daily quota: hold sending until then. */
export function getGoogleLimitUntil(): number | null {
  return readMs(KEY.googleLimitUntil);
}

export function holdForGoogleLimit(untilMs: number): void {
  props().setProperty(KEY.googleLimitUntil, String(untilMs));
}

/** 1.10.0: the day key the Queue was last archived, so it happens once a day. */
export function getArchivedOn(): string | null {
  return props().getProperty(KEY.archivedOn);
}

export function setArchivedOn(day: string): void {
  props().setProperty(KEY.archivedOn, day);
}

/** 1.15.0: the web app deployment Set up created or found (path A). */
export function getDeploymentId(): string | null {
  return props().getProperty(KEY.deploymentId);
}

export function setDeploymentId(id: string): void {
  props().setProperty(KEY.deploymentId, id);
}

/** 1.15.0: what "Undo update" goes back to: the saved Apps Script version and the sender version it holds. */
export function getUndo(): { versionNumber: number; senderVersion: string } | null {
  const n = readMs(KEY.undoVersionNumber);
  const v = props().getProperty(KEY.undoSenderVersion);
  return n !== null && v ? { versionNumber: n, senderVersion: v } : null;
}

export function setUndo(undo: { versionNumber: number; senderVersion: string } | null): void {
  if (undo === null) {
    props().deleteProperty(KEY.undoVersionNumber);
    props().deleteProperty(KEY.undoSenderVersion);
    return;
  }
  props().setProperties({ [KEY.undoVersionNumber]: String(undo.versionNumber), [KEY.undoSenderVersion]: undo.senderVersion });
}
