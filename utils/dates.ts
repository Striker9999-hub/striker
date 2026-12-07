/**
 * The one date format (design system): "8 Dec 2026" and "8 Dec 2026, 14:05",
 * 24-hour, in the user's own time zone. The year is left out in the current
 * year ("8 Dec, 14:05").
 */
const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function parse(at: string | number | Date): Date | null {
  const d = at instanceof Date ? at : new Date(at);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "8 Dec" this year, "8 Dec 2027" otherwise; "" for a bad date. */
export function formatDate(at: string | number | Date, now: Date = new Date()): string {
  const d = parse(at);
  if (!d) return "";
  return (d.getFullYear() === now.getFullYear() ? DAY_MONTH : DAY_MONTH_YEAR).format(d);
}

/** "8 Dec 2026" always, for dates that stand alone (a confirmation, a cooldown end). */
export function formatFullDate(at: string | number | Date): string {
  const d = parse(at);
  return d ? DAY_MONTH_YEAR.format(d) : "";
}

/** "8 Dec, 14:05" this year, "8 Dec 2027, 14:05" otherwise. */
export function formatDateTime(at: string | number | Date, now: Date = new Date()): string {
  const d = parse(at);
  return d ? `${formatDate(d, now)}, ${CLOCK.format(d)}` : "";
}
