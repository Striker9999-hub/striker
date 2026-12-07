/**
 * "Not now" (sender 1.7.0): the contact answered that the timing isn't
 * right. It stops follow-ups and adds no exclusion. They count as already
 * contacted until a cooldown has passed (default 90 days, 30–365), then
 * they may get one new email: only if nothing was emailed or queued to them
 * since "Not now" was marked. "Opted out" stays the permanent do-not-contact.
 */

export const NOT_NOW_DAYS = { min: 30, max: 365, default: 90 } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
/** With the year: the date can be up to a year away. */
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function clampNotNowDays(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return NOT_NOW_DAYS.default;
  return Math.min(NOT_NOW_DAYS.max, Math.max(NOT_NOW_DAYS.min, Math.round(n)));
}

export const notNowDaysItem = storage.defineItem<number>("local:notNowCooldownDays", { fallback: NOT_NOW_DAYS.default });

export async function loadNotNowDays(): Promise<number> {
  return clampNotNowDays(await notNowDaysItem.getValue());
}

export async function saveNotNowDays(v: unknown): Promise<number> {
  const days = clampNotNowDays(v);
  await notNowDaysItem.setValue(days);
  return days;
}

/** When the contact may be emailed again; null without a readable "Not now" time. */
export function notNowUntil(notNowAt: string | undefined, days: number): Date | null {
  const t = notNowAt ? Date.parse(notNowAt) : NaN;
  return Number.isNaN(t) ? null : new Date(t + clampNotNowDays(days) * DAY_MS);
}

export interface NotNowFacts {
  notNowAt?: string;
  /** The latest time anything was queued or sent to them (the Sheet's answer). */
  latestAt?: string;
  /** This browser's latest queue time for them, if any. */
  queuedAt?: string;
}

export type NotNowState = { state: "cooling" | "available"; until: Date } | null;

/**
 * cooling: still within the cooldown (counts as contacted). available: the
 * cooldown passed and nothing went to them since. null: no "Not now", or
 * they were emailed again after it (back to "already contacted").
 */
export function notNowState(f: NotNowFacts | undefined, days: number, now: Date): NotNowState {
  if (!f?.notNowAt) return null;
  const until = notNowUntil(f.notNowAt, days);
  if (!until) return null;
  if ([f.latestAt, f.queuedAt].some((t) => t && t > f.notNowAt!)) return null;
  return { state: now.getTime() >= until.getTime() ? "available" : "cooling", until };
}

/** "Not now — can contact again on 8 Mar 2027" (or "since …" once available). */
export function notNowText(f: NotNowFacts | undefined, days: number, now: Date): string | null {
  const s = notNowState(f, days, now);
  if (!s) return null;
  const date = dateFmt.format(s.until);
  return s.state === "cooling" ? `Not now — can contact again on ${date}` : `Not now — can contact again since ${date}`;
}
