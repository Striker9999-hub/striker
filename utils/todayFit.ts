/**
 * Send & track (sender 1.9.0): will today's waiting emails fit? A rough run
 * of the sender's own rules for the rest of today (the Sheet's day): Send
 * now emails first, then the others in Sheet order, each only inside its
 * recipient's window, one per average gap, up to today's total. The Sheet
 * decides for real; this only warns early.
 */
import { clampSendWindow, parseTime } from "@/shared/limits";
import type { QueueItemView, SenderStatus } from "@/shared/types";
import { isPendingItem, isSendingNow, recipientZone } from "./sendNow";

const MINUTE_MS = 60_000;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface TodayFit {
  /** Waiting emails expected to go today. */
  today: number;
  /** Waiting emails left for later days. */
  later: number;
  /** What stops them: today's total, or the recipients' business hours. */
  reason: "cap" | "hours" | null;
  /** The next sending day after today, in the Sheet's time zone (0 = Sunday). */
  nextDay: number;
  /** The fewest emails a day (the bottom of the daily range): what surely fits on one later day. */
  perDay: number;
}

type Status = Pick<SenderStatus, "sentToday" | "dailyCap" | "nextSendAt" | "settings" | "window" | "sheetTimeZone">;

export function makeClock(timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return (at: number) => {
    const parts = fmt.formatToParts(at);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return { day: DAY_NAMES.indexOf(get("weekday")), date: `${get("year")}-${get("month")}-${get("day")}`, minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
  };
}

export function estimateTodayFit(items: readonly QueueItemView[], status: Status, now: Date): TodayFit {
  const window = clampSendWindow(status.settings?.sendWindow);
  const start = parseTime(window.start) as number;
  const end = parseTime(window.end) as number;
  const sheetZone = status.sheetTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sheetClock = makeClock(sheetZone);
  const today = sheetClock(now.getTime()).date;

  const pending = items.filter(isPendingItem);
  const order = [...pending.filter(isSendingNow), ...pending.filter((i) => !isSendingNow(i))];
  const zoneOf = new Map(order.map((i) => [i.id, recipientZone(i, status)]));
  const clocks = new Map<string, ReturnType<typeof makeClock>>();
  const inWindow = (zone: string, at: number) => {
    let clock = clocks.get(zone);
    if (!clock) clocks.set(zone, (clock = makeClock(zone)));
    const t = clock(at);
    return window.days.includes(t.day) && t.minutes >= start && t.minutes < end;
  };

  const gap = status.settings ? (status.settings.gapRangeMinutes[0] + status.settings.gapRangeMinutes[1]) / 2 : 5.5;
  const room = Math.max(0, status.dailyCap - status.sentToday);
  const next = status.nextSendAt ? Date.parse(status.nextSendAt) : Number.NaN;
  let t = Math.max(Math.ceil((now.getTime() + 1) / MINUTE_MS) * MINUTE_MS, Number.isNaN(next) ? 0 : next);
  let sent = 0;
  const left = [...order];
  // At most one day of minutes: stop at the Sheet's midnight.
  for (let guard = 0; guard < 24 * 60 && left.length > 0 && sent < room; guard++) {
    if (sheetClock(t).date !== today) break;
    const i = left.findIndex((item) => isSendingNow(item) || inWindow(zoneOf.get(item.id)!, t));
    if (i < 0) {
      t += MINUTE_MS;
      continue;
    }
    left.splice(i, 1);
    sent++;
    t += Math.round(gap * MINUTE_MS);
  }

  let nextDay = sheetClock(now.getTime()).day;
  for (let k = 1; k <= 7; k++) {
    const d = (nextDay + k) % 7;
    if (window.days.includes(d)) {
      nextDay = d;
      break;
    }
  }
  const later = left.length;
  const perDay = status.settings?.dailySendsMin ?? status.settings?.dailySends ?? status.dailyCap;
  return { today: sent, later, reason: later === 0 ? null : sent >= room ? "cap" : "hours", nextDay, perDay };
}

/** "About 12 emails will go tomorrow (today's limit is reached)." or null when everything fits. */
export function todayFitText(fit: TodayFit, now: Date, sheetTimeZone: string): string | null {
  if (fit.later === 0) return null;
  const todayDay = DAY_NAMES.indexOf(new Intl.DateTimeFormat("en-US", { timeZone: sheetTimeZone, weekday: "short" }).format(now));
  const when = fit.nextDay === (todayDay + 1) % 7 ? "tomorrow" : `on ${new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(new Date(Date.UTC(2026, 10, 15 + fit.nextDay)))}`;
  const n = fit.later === 1 ? "1 email" : `${fit.later} emails`;
  const why = fit.reason === "cap" ? "today's total is reached" : "they don't fit in the recipients' business hours today at the current gap";
  return fit.later <= fit.perDay ? `About ${n} will go ${when} (${why}).` : `About ${n} will go over the next sending days, starting ${when} (${why}).`;
}
