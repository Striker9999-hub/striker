import { sha256Hex } from "./digest";
import { dailyTotal, dayKey } from "./logic/cap";
import type { Settings } from "./logic/settings";
import { getDailySeed } from "./state";

/** 1.9.0: today's sending total in the Sheet's time zone, from the daily range. */
export function todaysCap(settings: Settings, now: Date, timeZone: string): number {
  return dailyTotal(settings.send, dayKey(now, timeZone), getDailySeed(), sha256Hex);
}
