import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatFullDate } from "@/utils/dates";

describe("the one date format", () => {
  const now = new Date(2026, 11, 8, 12, 0);
  it("leaves out the year in the current year, 24-hour clock", () => {
    expect(formatDate(new Date(2026, 11, 8, 14, 5), now)).toBe("8 Dec");
    expect(formatDateTime(new Date(2026, 11, 8, 14, 5), now)).toBe("8 Dec, 14:05");
    expect(formatDateTime(new Date(2027, 0, 6, 9, 0), now)).toBe("6 Jan 2027, 09:00");
  });
  it("always has the year for standalone dates; bad input gives an empty string", () => {
    expect(formatFullDate(new Date(2026, 11, 8))).toBe("8 Dec 2026");
    expect(formatDate("nope", now)).toBe("");
    expect(formatDateTime("", now)).toBe("");
  });
});
