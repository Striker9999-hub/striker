import { storage } from "wxt/utils/storage";
import { type SendSettings, clampSendSettings } from "@/shared/limits";

/**
 * Extension-side settings. Everything lives in chrome.storage.local on this
 * device only (FR02, NFR12, NFR13); nothing is synced or sent to the developer.
 */

export const geminiApiKeyItem = storage.defineItem<string>("local:geminiApiKey", { fallback: "" });

export const sendSettingsItem = storage.defineItem<SendSettings>("local:sendSettings", {
  fallback: clampSendSettings(),
});

export async function loadGeminiKey(): Promise<string> {
  return cleanGeminiKey(await geminiApiKeyItem.getValue());
}

/** Invisible characters that copying can add; never part of a key. */
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

/** Trims and drops invisible characters (zero-width space, BOM, soft hyphen). */
export function cleanGeminiKey(key: string): string {
  return key.replace(INVISIBLE, "").trim();
}

/** True when the key has anything besides the characters keys are made of. */
export function hasUnusualKeyCharacters(key: string): boolean {
  return !/^[A-Za-z0-9._~+/=-]*$/.test(key);
}

export async function saveGeminiKey(key: string): Promise<void> {
  const trimmed = cleanGeminiKey(key);
  if (trimmed === "") await geminiApiKeyItem.removeValue();
  else await geminiApiKeyItem.setValue(trimmed);
}

/** Stored values are clamped again on read, so a tampered store can't exceed the limits. */
export async function loadSendSettings(): Promise<SendSettings> {
  return clampSendSettings(await sendSettingsItem.getValue());
}

/** False until sending settings were saved in this browser (the defaults are only a fallback). */
export async function hasStoredSendSettings(): Promise<boolean> {
  return (await browser.storage.local.get("sendSettings")).sendSettings !== undefined;
}

/** Clamps, saves and returns what was actually stored. */
export async function saveSendSettings(input: unknown): Promise<SendSettings> {
  const safe = clampSendSettings(isRecord(input) ? input : {});
  await sendSettingsItem.setValue(safe);
  return safe;
}

/** NFR14: removes everything Striker keeps in this browser. */
export async function deleteAllLocalData(): Promise<void> {
  await browser.storage.local.clear();
  await browser.storage.sync?.clear();
  await browser.storage.session?.clear();
}

/**
 * Soft format check. Google AI Studio keys either start with "AIza" (39
 * characters) or use the newer "AQ." format (variable length). Returns a
 * warning, never blocks saving.
 */
export function geminiKeyWarning(key: string): string | null {
  const k = cleanGeminiKey(key);
  if (k === "") return null;
  if (/\s/.test(k)) return "The key contains spaces. Check that you copied it correctly.";
  if (hasUnusualKeyCharacters(k)) {
    return "The key contains a character that can't be part of an API key. Delete it and paste the key again from Google AI Studio.";
  }
  if (k.startsWith("AQ.")) return k.length < 20 ? "This key looks too short. Check that you copied the whole key." : null;
  if (!k.startsWith("AIza")) {
    return 'This doesn\'t look like a Gemini API key (they usually start with "AIza" or "AQ."). You can still save it, and use Test key to check it.';
  }
  if (k.length !== 39) return "Gemini API keys that start with \"AIza\" are 39 characters long. Check that you copied the whole key.";
  return null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
