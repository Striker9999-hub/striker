import {
  DEFAULT_DAILY_SENDS,
  DEFAULT_FALLBACK_TIME_ZONE,
  DEFAULT_GAP_RANGE_MINUTES,
  DEFAULT_SEND_DAYS,
  DEFAULT_WINDOW_END,
  DEFAULT_WINDOW_START,
  MAX_DAILY_SENDS,
  MIN_GAP_MINUTES,
  type SendSettings,
  clampSendSettings,
} from "../../../shared/limits";
import { isDevModeOn, parseAllowlist } from "./allowlist";

/**
 * The only keys pushSettings may write. Never DEV_MODE, DEV_ALLOWLIST or
 * WEBAPP_URL (M3 §2.2); DEV_MODE changes only through setTestMode (1.18.0),
 * which the extension sends after the user confirms.
 */
export const PUSHABLE_SETTING_KEYS = [
  "DAILY_SENDS",
  "GAP_MIN",
  "GAP_MAX",
  "WINDOW_DAYS",
  "WINDOW_START",
  "WINDOW_END",
  "FALLBACK_TZ",
  "DAILY_SENDS_MIN", // 1.9.0
] as const;
export type PushableSettingKey = (typeof PUSHABLE_SETTING_KEYS)[number];

/** Rows written to the Settings tab on setup: [key, default, note]. */
export const DEFAULT_SETTINGS_ROWS: readonly (readonly [string, string, string])[] = [
  ["WEBAPP_URL", "", "Paste your web app URL here after deploying: Deploy → Manage deployments → Web app URL (ends in /exec)."],
  ["DEV_MODE", "TRUE", "While TRUE, only DEV_ALLOWLIST addresses receive mail. Set to FALSE (here, or with the Test mode switch in Striker → Settings) to send for real."],
  ["DEV_ALLOWLIST", "", "Addresses you own, separated by commas."],
  ["DAILY_SENDS", String(DEFAULT_DAILY_SENDS), `Most emails per day. Maximum ${MAX_DAILY_SENDS}.`],
  ["DAILY_SENDS_MIN", String(DEFAULT_DAILY_SENDS), "Fewest emails per day. Each day a random total between this and DAILY_SENDS is picked; the same number = a fixed total."],
  ["GAP_MIN", String(DEFAULT_GAP_RANGE_MINUTES[0]), `Minutes between sends, lower bound. Minimum ${MIN_GAP_MINUTES}.`],
  ["GAP_MAX", String(DEFAULT_GAP_RANGE_MINUTES[1]), "Minutes between sends, upper bound."],
  ["WINDOW_DAYS", DEFAULT_SEND_DAYS.join(","), "Days to send (1 = Monday ... 5 = Friday). Weekdays only."],
  ["WINDOW_START", DEFAULT_WINDOW_START, `Earliest send time, HH:MM. Not before ${DEFAULT_WINDOW_START}.`],
  ["WINDOW_END", DEFAULT_WINDOW_END, `Sending stops at this time, HH:MM. Not after ${DEFAULT_WINDOW_END}.`],
  ["FALLBACK_TZ", DEFAULT_FALLBACK_TIME_ZONE, "Time zone for contacts whose location is unknown, e.g. America/New_York. Blank = this Sheet's time zone."],
  ["ALERT_EMAIL", "TRUE", "TRUE: email you (only you) when the sender pauses itself; at most one per pause, counts toward the daily limit."],
];

export interface Settings {
  send: SendSettings;
  devMode: boolean;
  allowlist: ReadonlySet<string>;
  /** M7 C12: on unless the cell says FALSE (missing on Sheets set up before 1.4.0). */
  alertEmail: boolean;
}

/** ALERT_EMAIL is on unless it clearly says off. */
export function isAlertEmailOn(value: string | undefined): boolean {
  return !/^\s*(false|no|off|0)\s*$/i.test(value ?? "");
}

function num(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Settings-tab values (by key) → clamped settings. Hand edits can't exceed the limits. */
export function parseSettings(values: Readonly<Record<string, string | undefined>>): Settings {
  const days = values.WINDOW_DAYS?.trim()
    ? values.WINDOW_DAYS.split(/[\s,;]+/)
        .filter(Boolean)
        .map(Number)
    : undefined;
  const gapMin = num(values.GAP_MIN);
  const gapMax = num(values.GAP_MAX);
  return {
    send: clampSendSettings({
      dailySends: num(values.DAILY_SENDS),
      dailySendsMin: num(values.DAILY_SENDS_MIN),
      gapRangeMinutes: [gapMin ?? DEFAULT_GAP_RANGE_MINUTES[0], gapMax ?? DEFAULT_GAP_RANGE_MINUTES[1]],
      sendWindow: {
        days,
        start: values.WINDOW_START?.trim(),
        end: values.WINDOW_END?.trim(),
        fallbackTimeZone: values.FALLBACK_TZ?.trim() || null,
      },
    }),
    devMode: isDevModeOn(values.DEV_MODE),
    allowlist: parseAllowlist(values.DEV_ALLOWLIST),
    alertEmail: isAlertEmailOn(values.ALERT_EMAIL),
  };
}

/** Clamped settings → Settings-tab cells; parseSettings(settingsToCells(s)).send equals s. */
export function settingsToCells(send: SendSettings): Record<PushableSettingKey, string> {
  return {
    DAILY_SENDS: String(send.dailySends),
    GAP_MIN: String(send.gapRangeMinutes[0]),
    GAP_MAX: String(send.gapRangeMinutes[1]),
    WINDOW_DAYS: send.sendWindow.days.join(","),
    WINDOW_START: send.sendWindow.start,
    WINDOW_END: send.sendWindow.end,
    FALLBACK_TZ: send.sendWindow.fallbackTimeZone ?? "",
    DAILY_SENDS_MIN: String(send.dailySendsMin),
  };
}
