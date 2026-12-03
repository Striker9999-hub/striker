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
  return geminiApiKeyItem.getValue();
}

export async function saveGeminiKey(key: string): Promise<void> {
  const trimmed = key.trim();
  if (trimmed === "") await geminiApiKeyItem.removeValue();
  else await geminiApiKeyItem.setValue(trimmed);
}

/** Stored values are clamped again on read, so a tampered store can't exceed the limits. */
export async function loadSendSettings(): Promise<SendSettings> {
  return clampSendSettings(await sendSettingsItem.getValue());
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
  const k = key.trim();
  if (k === "") return null;
  if (/\s/.test(k)) return "The key contains spaces. Check that you copied it correctly.";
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
