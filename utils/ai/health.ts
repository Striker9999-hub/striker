/**
 * Per-provider health (docs/ai-providers-design.md §16.1, §16.3). Pure:
 * the store (store.ts) saves it in chrome.storage.local.
 *
 * - bad key / payment: disabled until the user fixes it (re-enabling runs
 *   Test connection first);
 * - quota today: held until the provider's reset, else the next midnight UTC;
 * - outage / timeout: backoff 1, 5, 15, 60 minutes, cleared by a success;
 * - a model switch is remembered until the user has seen it.
 */
import { ERROR_ACTIONS, type AiErrorClass } from "./errors";

export const BACKOFF_MINUTES = [1, 5, 15, 60] as const;

export type HealthDot = "green" | "amber" | "red";

export interface ProviderHealth {
  disabled?: { cls: "bad_key" | "payment"; at: string };
  /** Skip until this time (ms): today's quota is used up. */
  heldUntil?: number;
  backoff?: { step: number; until: number };
  modelChange?: { from: string; to: string; at: string; seen?: true };
  /** The last health check or call result shown as a dot. */
  lastCheck?: { at: string; dot: HealthDot; message: string };
}

/** The next midnight UTC after `now` (used when a provider doesn't say when its daily limit resets). */
export function nextUtcMidnight(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

export function afterFailure(h: ProviderHealth, f: { cls: AiErrorClass; resetAt?: number }, now: number): ProviderHealth {
  const action = ERROR_ACTIONS[f.cls];
  const at = new Date(now).toISOString();
  switch (action) {
    case "disable":
      return { ...h, disabled: { cls: f.cls as "bad_key" | "payment", at } };
    case "hold_today":
    case "wait_once": // reached here only after the one wait failed too
      return { ...h, heldUntil: f.resetAt && f.resetAt > now ? f.resetAt : nextUtcMidnight(now) };
    case "backoff": {
      const step = Math.min((h.backoff?.step ?? -1) + 1, BACKOFF_MINUTES.length - 1);
      return { ...h, backoff: { step, until: now + BACKOFF_MINUTES[step]! * 60_000 } };
    }
    default:
      return h;
  }
}

/** A call worked: backoff and holds end. A disable stays until the user re-enables. */
export function afterSuccess(h: ProviderHealth): ProviderHealth {
  const { backoff: _b, heldUntil: _h, ...rest } = h;
  return rest;
}

export type Availability = { ok: true } | { ok: false; why: "disabled" | "held" | "backoff"; until?: number };

export function availability(h: ProviderHealth | undefined, now: number): Availability {
  if (!h) return { ok: true };
  if (h.disabled) return { ok: false, why: "disabled" };
  if (h.heldUntil && now < h.heldUntil) return { ok: false, why: "held", until: h.heldUntil };
  if (h.backoff && now < h.backoff.until) return { ok: false, why: "backoff", until: h.backoff.until };
  return { ok: true };
}

/** green: works; amber: held, backing off, or an unseen model change; red: disabled or the last check failed. */
export function healthDot(h: ProviderHealth | undefined, now: number): HealthDot {
  if (!h) return "green";
  if (h.disabled || h.lastCheck?.dot === "red") return "red";
  if (!availability(h, now).ok || (h.modelChange && !h.modelChange.seen) || h.lastCheck?.dot === "amber") return "amber";
  return "green";
}

/** Re-enabling after the user fixed the key or added credit (after a passing Test connection). */
export function reenabled(h: ProviderHealth): ProviderHealth {
  const { disabled: _d, backoff: _b, heldUntil: _h, ...rest } = h;
  return rest;
}
