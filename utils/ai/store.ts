/**
 * The user's AI providers and their health, in chrome.storage.local only
 * (keys never leave it except in the provider's own request header).
 * "Delete all my data" clears them with the rest of storage.local.
 *
 * The Gemini key keeps living in local:geminiApiKey (Settings and the
 * existing research and drafting code read it there); its provider entry
 * holds only the model and on/off switch.
 */
import { AI_PRESETS, cleanAccountId, presetById, type PresetId } from "@/shared/aiProviders";
import { geminiApiKeyItem } from "../settings";
import type { AiErrorClass } from "./errors";
import { afterFailure, afterSuccess, reenabled, type ProviderHealth } from "./health";
import type { ProviderConfig } from "./adapters";

export interface StoredProvider {
  id: PresetId;
  /** Empty for Gemini (its key is in local:geminiApiKey). */
  key: string;
  model: string;
  enabled: boolean;
  /** Cloudflare: the account ID (validated, 32 hex characters). */
  accountId?: string;
  /** Paid providers: the user confirmed the spending-limit reminder (§16.5). */
  spendingLimitAcknowledged?: true;
  /** Mistral's free plan: the user confirmed they turned off training (§17.5); allows the Writer job. */
  trainingOptOutConfirmed?: true;
}

export interface ProviderSetup extends ProviderConfig {
  enabled: boolean;
  spendingLimitAcknowledged?: true;
  trainingOptOutConfirmed?: true;
}

export const aiProvidersItem = storage.defineItem<StoredProvider[]>("local:aiProviders", { fallback: [] });
export const aiHealthItem = storage.defineItem<Partial<Record<PresetId, ProviderHealth>>>("local:aiHealth", { fallback: {} });

const order = (id: PresetId) => AI_PRESETS.findIndex((p) => p.id === id);
const usesGeminiKeyItem = (id: PresetId) => id === "gemini";

/** Every provider the user has set up, in preset order. The free Gemini entry appears as soon as a Gemini key is saved. */
export async function loadProviders(): Promise<ProviderSetup[]> {
  const [stored, geminiKey] = await Promise.all([aiProvidersItem.getValue(), geminiApiKeyItem.getValue()]);
  const out: ProviderSetup[] = [];
  for (const s of stored) {
    if (!presetById(s.id)) continue; // a provider removed from the list
    const key = usesGeminiKeyItem(s.id) ? geminiKey.trim() : s.key;
    if (key === "") continue;
    const setup: ProviderSetup = { id: s.id, key, model: s.model, enabled: s.enabled };
    if (s.accountId) setup.accountId = s.accountId;
    if (s.spendingLimitAcknowledged) setup.spendingLimitAcknowledged = true;
    if (s.trainingOptOutConfirmed) setup.trainingOptOutConfirmed = true;
    out.push(setup);
  }
  if (geminiKey.trim() !== "" && !out.some((p) => p.id === "gemini")) out.push({ id: "gemini", key: geminiKey.trim(), model: "auto", enabled: true });
  return out.sort((a, b) => order(a.id) - order(b.id));
}

/** Adds or replaces one provider. */
export async function saveProvider(p: ProviderSetup): Promise<void> {
  if (!presetById(p.id)) throw new Error(`Unknown AI provider ${p.id}`);
  const stored = (await aiProvidersItem.getValue()).filter((s) => s.id !== p.id);
  const entry: StoredProvider = { id: p.id, key: usesGeminiKeyItem(p.id) ? "" : p.key.trim(), model: p.model, enabled: p.enabled };
  if (p.spendingLimitAcknowledged) entry.spendingLimitAcknowledged = true;
  if (presetById(p.id)!.needsAccountId) {
    const id = cleanAccountId(p.accountId ?? "");
    if (!id) throw new Error("The account ID must be 32 letters a–f and digits.");
    entry.accountId = id;
  }
  if (p.trainingOptOutConfirmed) entry.trainingOptOutConfirmed = true;
  if (usesGeminiKeyItem(p.id)) await geminiApiKeyItem.setValue(p.key.trim());
  await aiProvidersItem.setValue([...stored, entry]);
}

/** Removes a provider and its key (Gemini: also the saved Gemini key). */
export async function removeProvider(id: PresetId): Promise<void> {
  await aiProvidersItem.setValue((await aiProvidersItem.getValue()).filter((s) => s.id !== id));
  if (usesGeminiKeyItem(id)) await geminiApiKeyItem.removeValue();
  const health = { ...(await aiHealthItem.getValue()) };
  delete health[id];
  await aiHealthItem.setValue(health);
}

export async function loadHealth(): Promise<Partial<Record<PresetId, ProviderHealth>>> {
  return aiHealthItem.getValue();
}

async function updateHealth(id: PresetId, fn: (h: ProviderHealth) => ProviderHealth): Promise<ProviderHealth> {
  const all = { ...(await aiHealthItem.getValue()) };
  const next = fn(all[id] ?? {});
  all[id] = next;
  await aiHealthItem.setValue(all);
  return next;
}

export const recordFailure = (id: PresetId, f: { cls: AiErrorClass; resetAt?: number }, now = Date.now()) => updateHealth(id, (h) => afterFailure(h, f, now));
export const recordSuccess = (id: PresetId) => updateHealth(id, afterSuccess);
export const recordReenabled = (id: PresetId) => updateHealth(id, reenabled);

/** A retired model was replaced: remember it so the draft and Settings show the change (§16.1). */
export async function recordModelChange(id: PresetId, from: string, to: string, now = Date.now()): Promise<void> {
  const stored = await aiProvidersItem.getValue();
  const existing = stored.find((s) => s.id === id);
  const rest = stored.filter((s) => s.id !== id);
  await aiProvidersItem.setValue([...rest, { ...(existing ?? { id, key: "", enabled: true }), model: to }]);
  await updateHealth(id, (h) => ({ ...h, modelChange: { from, to, at: new Date(now).toISOString() } }));
}

export const markModelChangeSeen = (id: PresetId) =>
  updateHealth(id, (h) => (h.modelChange ? { ...h, modelChange: { ...h.modelChange, seen: true } } : h));
