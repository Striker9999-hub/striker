/**
 * "Check for new AI options" (docs/ai-providers-design.md §17.3). Fetches
 * the curated provider list from the project's GitHub Pages site: JSON
 * data only, validated against a fixed schema. Entries that fail
 * validation or aren't marked verified are ignored, base URLs must be on
 * the allow-list fixed in code, and nothing changes until the user adds an
 * offered model. The bundled list (shared/aiProviders.ts) stays the
 * offline fallback; docs/guide/ai-providers.json is generated from it
 * (tests/ai/remoteList.test.ts keeps them in step).
 */
import { AI_PRESETS, isAllowedApiUrl, isApprovedOpenRouterModel, presetById, type PresetId, type ProviderPreset } from "@/shared/aiProviders";

export const REMOTE_LIST_URL = "https://striker9999-hub.github.io/striker/ai-providers.json";
export const REMOTE_LIST_VERSION = 1;
const MAX_PROVIDERS = 50;
const MAX_MODELS = 30;

export interface RemoteEntry {
  id: string;
  label: string;
  tier: "free" | "paid";
  baseUrl: string;
  models: string[];
  checkedOn: string;
  verified: { by: string; on: string; testSet: "pending" | "passed" | "failed" };
}

/** What docs/guide/ai-providers.json contains, built from the bundled presets. */
export function bundledList(): { version: number; about: string; providers: RemoteEntry[] } {
  return {
    version: REMOTE_LIST_VERSION,
    about: "Striker's curated list of verified AI providers (docs/ai-providers-design.md §17). Data only; generated from shared/aiProviders.ts.",
    providers: AI_PRESETS.map((p) => ({ id: p.id, label: p.label, tier: p.tier, baseUrl: p.baseUrl, models: [...p.models], checkedOn: p.checkedOn, verified: { ...p.verified } })),
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-z0-9-]{2,30}$/;
const MODEL = /^[\w@.:/-]{1,100}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() !== "" && v.length <= max ? v.trim() : null);

/** Keeps only well-formed, verified entries on allowed hosts. */
export function validateRemoteList(raw: unknown): { entries: RemoteEntry[]; rejected: number } {
  if (!isRecord(raw) || raw.version !== REMOTE_LIST_VERSION || !Array.isArray(raw.providers)) return { entries: [], rejected: 0 };
  const entries: RemoteEntry[] = [];
  let rejected = 0;
  for (const e of raw.providers.slice(0, MAX_PROVIDERS)) {
    const v = isRecord(e) && isRecord(e.verified) ? e.verified : null;
    const id = isRecord(e) && typeof e.id === "string" && ID.test(e.id) ? e.id : null;
    const label = isRecord(e) ? text(e.label, 60) : null;
    const tier = isRecord(e) && (e.tier === "free" || e.tier === "paid") ? e.tier : null;
    const baseUrl = isRecord(e) && typeof e.baseUrl === "string" && isAllowedApiUrl(e.baseUrl) ? e.baseUrl : null;
    const models = isRecord(e) && Array.isArray(e.models) && e.models.length <= MAX_MODELS && e.models.every((m) => typeof m === "string" && MODEL.test(m)) ? (e.models as string[]) : null;
    const checkedOn = isRecord(e) && typeof e.checkedOn === "string" && DATE.test(e.checkedOn) ? e.checkedOn : null;
    const by = v ? text(v.by, 80) : null;
    const on = v && typeof v.on === "string" && DATE.test(v.on) ? v.on : null;
    const testSet = v && (v.testSet === "pending" || v.testSet === "passed" || v.testSet === "failed") ? v.testSet : null;
    if (!id || !label || !tier || !baseUrl || !models || !checkedOn || !by || !on || !testSet || testSet === "failed") {
      rejected++;
      continue;
    }
    entries.push({ id, label, tier, baseUrl, models, checkedOn, verified: { by, on, testSet } });
  }
  return { entries, rejected };
}

export type Offer =
  /** New models for a provider Striker knows: the user can pick them on its card. */
  | { kind: "models"; id: PresetId; label: string; models: string[] }
  /** A provider this version can't call yet: it comes with a Striker update. */
  | { kind: "provider"; label: string; tier: "free" | "paid" }
  /** The list has newer details than this version (limits, privacy). */
  | { kind: "details"; id: PresetId; label: string; checkedOn: string };

/** What the remote list offers beyond the bundled one and the models already added. */
export function offersFrom(entries: readonly RemoteEntry[], added: Partial<Record<PresetId, readonly string[]>> = {}): Offer[] {
  const out: Offer[] = [];
  for (const e of entries) {
    const p: ProviderPreset | undefined = presetById(e.id);
    if (!p) {
      out.push({ kind: "provider", label: e.label, tier: e.tier });
      continue;
    }
    // The remote list can't move a known provider to another host.
    if (e.baseUrl !== p.baseUrl) continue;
    const known = new Set([...p.models, ...(added[p.id] ?? [])]);
    const fresh = e.models.filter((m) => !known.has(m) && (p.id !== "openrouter" || isApprovedOpenRouterModel(m)));
    if (fresh.length) out.push({ kind: "models", id: p.id, label: p.label, models: fresh });
    if (e.checkedOn > p.checkedOn) out.push({ kind: "details", id: p.id, label: p.label, checkedOn: e.checkedOn });
  }
  return out;
}

/** Models the user added from the remote list, per provider. */
export const aiExtraModelsItem = storage.defineItem<Partial<Record<PresetId, string[]>>>("local:aiExtraModels", { fallback: {} });

export async function addOfferedModels(id: PresetId, models: readonly string[]): Promise<void> {
  const all = { ...(await aiExtraModelsItem.getValue()) };
  all[id] = [...new Set([...(all[id] ?? []), ...models])];
  await aiExtraModelsItem.setValue(all);
}

/** Swappable in tests. */
export const remoteListTransport = {
  fetch: (input: string, init?: RequestInit): Promise<Response> => globalThis.fetch(input, init),
};

export type CheckResult = { ok: true; offers: Offer[]; rejected: number } | { ok: false; message: string };

export async function checkForNewOptions(): Promise<CheckResult> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await remoteListTransport.fetch(REMOTE_LIST_URL, { credentials: "omit", cache: "no-cache", signal: controller.signal });
    if (!res.ok) return { ok: false, message: `The list isn't available right now (HTTP ${res.status}). Striker keeps using its built-in list.` };
    const raw: unknown = await res.json().catch(() => null);
    const { entries, rejected } = validateRemoteList(raw);
    if (entries.length === 0) return { ok: false, message: "The list couldn't be read. Striker keeps using its built-in list." };
    return { ok: true, offers: offersFrom(entries, await aiExtraModelsItem.getValue()), rejected };
  } catch {
    return { ok: false, message: "Couldn't reach the list. Check your connection; Striker keeps using its built-in list." };
  } finally {
    clearTimeout(t);
  }
}
