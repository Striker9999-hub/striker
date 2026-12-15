/**
 * Send & track (1.18.0): when each waiting email is planned to go, so a
 * send at night for you (morning for them) doesn't look broken. A rough run
 * of the sender's rules, like todayFit but over the next two weeks: Send now
 * emails first, then Sheet order, each only inside its recipient's window,
 * one per average gap, up to a total per Sheet day. An estimate only.
 */
import { clampSendWindow, parseTime } from "@/shared/limits";
import type { QueueItemView, SenderStatus } from "@/shared/types";
import { isPendingItem, isSendingNow, recipientZone } from "./sendNow";
import { makeClock } from "./todayFit";
import { zoneCity } from "./timeZones";

const MINUTE_MS = 60_000;
const IDLE_STEP_MS = 5 * MINUTE_MS;
const HORIZON_DAYS = 14;

type Status = Pick<SenderStatus, "sentToday" | "dailyCap" | "nextSendAt" | "settings" | "window" | "sheetTimeZone">;

/** Planned send time (ms) per waiting email id; emails past the horizon are missing. */
export function planSendTimes(items: readonly QueueItemView[], status: Status, now: Date): Map<string, number> {
  const out = new Map<string, number>();
  const window = clampSendWindow(status.settings?.sendWindow);
  const start = parseTime(window.start) as number;
  const end = parseTime(window.end) as number;
  const sheetClock = makeClock(status.sheetTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone);
  const pending = items.filter(isPendingItem);
  const left = [...pending.filter(isSendingNow), ...pending.filter((i) => !isSendingNow(i))];
  const zoneOf = new Map(left.map((i) => [i.id, recipientZone(i, status)]));
  const clocks = new Map<string, ReturnType<typeof makeClock>>();
  const inWindow = (zone: string, at: number) => {
    let clock = clocks.get(zone);
    if (!clock) clocks.set(zone, (clock = makeClock(zone)));
    const t = clock(at);
    return window.days.includes(t.day) && t.minutes >= start && t.minutes < end;
  };
  const gap = status.settings ? (status.settings.gapRangeMinutes[0] + status.settings.gapRangeMinutes[1]) / 2 : 5.5;
  const perDay = status.settings ? Math.round((status.settings.dailySendsMin + status.settings.dailySends) / 2) : status.dailyCap;
  const next = status.nextSendAt ? Date.parse(status.nextSendAt) : Number.NaN;
  let t = Math.max(Math.ceil((now.getTime() + 1) / MINUTE_MS) * MINUTE_MS, Number.isNaN(next) ? 0 : next);
  const stop = now.getTime() + HORIZON_DAYS * 24 * 60 * MINUTE_MS;
  let day = sheetClock(t).date;
  let room = Math.max(0, status.dailyCap - status.sentToday);
  while (left.length > 0 && t < stop) {
    const today = sheetClock(t).date;
    if (today !== day) {
      day = today;
      room = perDay;
    }
    const i = room > 0 ? left.findIndex((item) => isSendingNow(item) || inWindow(zoneOf.get(item.id)!, t)) : -1;
    if (i < 0) {
      t += IDLE_STEP_MS;
      continue;
    }
    out.set(left[i]!.id, t);
    left.splice(i, 1);
    room--;
    t += Math.round(gap * MINUTE_MS);
  }
  return out;
}

const fmt = (zone: string, withDay: boolean) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...(withDay ? { weekday: "short" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
 * "Tue 09:00 New York · 22:00 your time" (the day again when it differs
 * for you); just "Tue 09:00" when the recipient is in your zone.
 */
export function plannedLabel(at: number, recipientZone: string, myZone = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const theirs = fmt(recipientZone, true).format(at).replace(",", "");
  const mine = fmt(myZone, true).format(at).replace(",", "");
  if (theirs === mine) return theirs;
  const sameDay = theirs.split(" ")[0] === mine.split(" ")[0];
  return `${theirs} ${zoneCity(recipientZone)} · ${sameDay ? fmt(myZone, false).format(at) : mine} your time`;
}
