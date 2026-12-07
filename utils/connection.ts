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
