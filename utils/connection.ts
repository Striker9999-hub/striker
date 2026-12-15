/**
 * The connection to the user's sender, kept in chrome.storage.local next to
 * the Gemini key (M3 design §1.1). Delete-all clears it with everything else.
 */
import { storage } from "wxt/utils/storage";
import {
  type Connection,
  isValidSecret,
  isValidWebAppUrl,
  parseConnectionCode,
} from "@/shared/connection";
import { type SendSettings, clampSendSettings } from "@/shared/limits";
import { formatDays } from "@/shared/statusText";
import type { SenderStatus } from "@/shared/types";
import { type SenderError, type SenderResult, callSender, senderError } from "./sender";

/** Oldest sender this extension works with (NFR19). */
export const MIN_SENDER_VERSION = "1.1.0";

/** The sender bundled with this extension (apps-script/src/version.ts; a test keeps them equal). */
export const LATEST_SENDER_VERSION = "1.18.0";

/** First sender that accepts emails without the opt-out line (OPT_OUT_OFF). */
export const OPT_OUT_OFF_SENDER = "1.12.0";

/** First sender that sends warm weekend notes only in their Sat/Sun window (older ones would ignore it). */
export const WEEKEND_NOTE_SENDER = "1.14.0";
/** M11: updateSender and undoSenderUpdate (one-click updates from Settings). */
export const ONE_CLICK_UPDATE_SENDER = "1.15.1";
/** renameSheet, and the Sheet's name and link in getStatus. */
export const SHEET_NAME_SENDER = "1.16.0";
/** The Test mode switch (setTestMode). */
export const TEST_MODE_SENDER = "1.18.0";

/**
 * The GitHub release with this sender's two files (Code.js, appsscript.json).
 * A workflow (.github/workflows/sender-release.yml) publishes one for every
 * sender version, tagged sender-v<version>.
 */
export function senderReleaseUrl(version = LATEST_SENDER_VERSION): string {
  return `https://github.com/Striker9999-hub/striker/releases/tag/sender-v${version}`;
}

/** What each sender version adds, in plain words, for the update banner. */
export const SENDER_CHANGES: readonly { version: string; adds: string }[] = [
  { version: "1.4.0", adds: "campaigns, outcomes and pause alerts" },
  { version: "1.6.0", adds: "deleting campaigns" },
  { version: "1.7.0", adds: "your own opt-out line and Not now" },
  { version: "1.8.0", adds: "Send now" },
  { version: "1.9.0", adds: "a daily range up to 70 emails" },
  { version: "1.10.0", adds: "waiting out Google's daily limit instead of pausing" },
  { version: "1.11.0", adds: "sending yourself a test of any email in Review" },
  { version: "1.12.0", adds: "sending without the opt-out line" },
  { version: "1.13.0", adds: "saving an edited email without its opt-out line" },
  { version: "1.14.0", adds: "warm weekend notes" },
  // 1.15.0 was published with code Apps Script couldn't parse; 1.15.1 is the same sender, fixed.
  { version: "1.15.1", adds: "one-click sender updates" },
  { version: "1.16.0", adds: "naming your Sheet in the setup wizard" },
  { version: "1.17.0", adds: "help turning on the Google setting Set up needs" },
  { version: "1.18.0", adds: "the Test mode switch in Settings" },
];

/** True when a newer sender than the connected one comes with this extension. */
export function senderUpdateReady(version: unknown): boolean {
  return typeof version === "string" && !isSenderVersionSupported(version, LATEST_SENDER_VERSION);
}

/** "Send now and a daily range up to 70 emails": what updating from `version` adds. */
export function senderUpdateAdds(version: unknown): string {
  const newer = SENDER_CHANGES.filter((c) => !isSenderVersionSupported(version, c.version)).map((c) => c.adds);
  if (newer.length <= 1) return newer[0] ?? "";
  return `${newer.slice(0, -1).join(", ")} and ${newer.at(-1)}`;
}

export interface StoredSender {
  url: string;
  secret: string;
  connectedAt: string;
  lastCheck?: { at: string; ok: boolean; version?: string };
}

export const senderItem = storage.defineItem<StoredSender | null>("local:sender", { fallback: null });

/** The stored connection, or null when missing or no longer valid (a tampered store never gets used). */
export async function loadSender(): Promise<StoredSender | null> {
  const s = await senderItem.getValue();
  if (!s || !isValidWebAppUrl(s.url) || !isValidSecret(s.secret)) return null;
  return s;
}

/** Removes URL and secret from this browser only; the Sheet keeps running. */
export async function disconnectSender(): Promise<void> {
  await senderItem.removeValue();
}

/** "1.10.0" > "1.9.2". Anything unparsable counts as too old. */
export function isSenderVersionSupported(version: unknown, min = MIN_SENDER_VERSION): boolean {
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const a = version.split(".").map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

export type ConnectInput = { code: string } | { url: string; secret: string };

/** Parses a pasted code, or the two-field fallback, strictly. */
export function connectionFromInput(input: ConnectInput): Connection | SenderError {
  if ("code" in input) return parseConnectionCode(input.code) ?? senderError("invalid_connection");
  const url = input.url.trim();
  const secret = input.secret.trim();
  if (!isValidWebAppUrl(url)) {
    return {
      kind: "invalid_connection",
      message: "That isn't a web app URL. It starts with https://script.google.com/ and ends in /exec.",
    };
  }
  if (!isValidSecret(secret)) {
    return { kind: "invalid_connection", message: "The secret is 64 characters long, using only 0–9 and a–f." };
  }
  return { url, secret };
}

export interface ConnectOutcome {
  status: SenderStatus;
  /** False when the sender is older than MIN_SENDER_VERSION: it works, but needs updating. */
  versionOk: boolean;
}

/**
 * Confirms a connection with getStatus before saving it, so a code that
 * doesn't reach the user's sender is never stored.
 */
export async function connectSender(input: ConnectInput, now = new Date()): Promise<SenderResult<ConnectOutcome>> {
  const conn = connectionFromInput(input);
  if (!("url" in conn)) return { ok: false, error: conn };
  const r = await callSender(conn, "getStatus");
  if (!r.ok) return r;
  const versionOk = isSenderVersionSupported(r.data.version);
  await senderItem.setValue({
    url: conn.url,
    secret: conn.secret,
    connectedAt: now.toISOString(),
    lastCheck: { at: now.toISOString(), ok: true, ...(typeof r.data.version === "string" ? { version: r.data.version } : {}) },
  });
  return { ok: true, data: { status: r.data, versionOk } };
}

/** getStatus on the stored connection; records the outcome as lastCheck. */
export async function checkSender(now = new Date()): Promise<SenderResult<SenderStatus> | null> {
  const s = await loadSender();
  if (!s) return null;
  const r = await callSender(s, "getStatus");
  const version = r.ok && typeof r.data.version === "string" ? r.data.version : s.lastCheck?.version;
  await senderItem.setValue({
    ...s,
    lastCheck: { at: now.toISOString(), ok: r.ok, ...(version ? { version } : {}) },
  });
  return r;
}

/** "AKfy…cdef": enough to recognise the deployment. */
export function maskDeploymentId(url: string): string {
  const id = /\/s\/([^/]+)\/exec$/.exec(url)?.[1] ?? "";
  return id.length > 8 ? `${id.slice(0, 4)}…${id.slice(-4)}` : "…";
}

export function maskSecret(secret: string): string {
  return `••••••••${secret.slice(-4)}`;
}

/** True when the Sheet's effective settings differ from this browser's (both clamped). */
export function settingsDiffer(local: SendSettings, sheet: SendSettings): boolean {
  return JSON.stringify(clampSendSettings(local)) !== JSON.stringify(clampSendSettings(sheet));
}

/** "40/day" or "40–70/day", "gap 5–6 min, Mon–Fri 09:00–17:00, Sheet's time zone". */
export function describeSettings(s: SendSettings): string {
  const days = formatDays(s.sendWindow.days);
  const zone = s.sendWindow.fallbackTimeZone ?? "Sheet's time zone";
  const perDay = s.dailySendsMin < s.dailySends ? `${s.dailySendsMin}–${s.dailySends}` : `${s.dailySends}`;
  return `${perDay}/day, gap ${s.gapRangeMinutes[0]}–${s.gapRangeMinutes[1]} min, ${days} ${s.sendWindow.start}–${s.sendWindow.end}, ${zone}`;
}
