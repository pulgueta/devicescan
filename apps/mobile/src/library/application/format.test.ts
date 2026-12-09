import { describe, expect, test } from "bun:test";

import { formatDayMonth, formatPageCount, formatTime, isSameDay } from "./format";

const utc = () => 0;
const berlinWinter = () => 60;
const bogota = () => -300;

describe("formatPageCount", () => {
  test("uses the singular for one page", () => {
    expect(formatPageCount(1)).toBe("1 page");
  });

  test("uses the plural for other counts", () => {
    expect(formatPageCount(2)).toBe("2 pages");
    expect(formatPageCount(0)).toBe("0 pages");
  });
});

describe("formatDayMonth", () => {
  test("gives the day with no leading zero and the short month name", () => {
    expect(formatDayMonth(new Date("2026-12-01T13:02:00Z"), utc)).toBe("1 Dec");
    expect(formatDayMonth(new Date("2026-11-28T09:00:00Z"), utc)).toBe("28 Nov");
  });

  test("uses the day of the phone's zone, not the UTC day", () => {
    const lateEvening = new Date("2026-11-30T23:30:00Z");

    expect(formatDayMonth(lateEvening, berlinWinter)).toBe("1 Dec");
    expect(formatDayMonth(new Date("2026-12-01T02:00:00Z"), bogota)).toBe("30 Nov");
  });
});

describe("formatTime", () => {
  test("gives the 24-hour time of the phone's zone", () => {
    expect(formatTime(new Date("2026-12-01T13:02:00Z"), berlinWinter)).toBe("14:02");
    expect(formatTime(new Date("2026-12-01T13:02:00Z"), bogota)).toBe("08:02");
  });

  test("keeps two digits for the hour and the minute", () => {
    expect(formatTime(new Date("2026-12-01T09:05:00Z"), utc)).toBe("09:05");
    expect(formatTime(new Date("2026-12-01T00:00:00Z"), utc)).toBe("00:00");
  });

  test("asks for the offset at the instant that it formats", () => {
    const summer = new Date("2026-07-01T12:00:00Z");
    const winter = new Date("2026-12-01T12:00:00Z");
    const berlin = (instant: Date) => (instant.getTime() === summer.getTime() ? 120 : 60);

    expect(formatTime(summer, berlin)).toBe("14:00");
    expect(formatTime(winter, berlin)).toBe("13:00");
  });
});

describe("isSameDay", () => {
  test("compares the days of the phone's zone", () => {
    const beforeMidnightUtc = new Date("2026-11-30T23:30:00Z");
    const afterMidnightUtc = new Date("2026-12-01T00:30:00Z");

    expect(isSameDay(beforeMidnightUtc, afterMidnightUtc, utc)).toBe(false);
    expect(isSameDay(beforeMidnightUtc, afterMidnightUtc, berlinWinter)).toBe(true);
  });

  test("does not match the same day of a different year", () => {
    expect(isSameDay(new Date("2026-12-01T12:00:00Z"), new Date("2027-12-01T12:00:00Z"), utc)).toBe(
      false,
    );
  });
});
