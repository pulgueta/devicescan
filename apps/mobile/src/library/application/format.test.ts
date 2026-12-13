import { describe, expect, test } from "bun:test";

import {
  formatDay,
  formatDayMonth,
  formatPageCount,
  formatScanTitle,
  formatTime,
  formatUnsavedPages,
  isSameDay,
} from "./format";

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

describe("formatDay", () => {
  const now = new Date("2026-12-09T10:00:00Z");

  test("gives no year for a day in the current year", () => {
    expect(formatDay(new Date("2026-12-01T13:02:00Z"), now, utc)).toBe("1 Dec");
  });

  test("adds the year for a day in a different year", () => {
    expect(formatDay(new Date("2025-12-02T00:01:00Z"), now, utc)).toBe("2 Dec 2025");
  });

  test("uses the year of the phone's zone, not the UTC year", () => {
    const newYearInBerlin = new Date("2026-12-31T23:30:00Z");

    expect(formatDay(newYearInBerlin, now, berlinWinter)).toBe("1 Jan 2027");
    expect(formatDay(newYearInBerlin, newYearInBerlin, berlinWinter)).toBe("1 Jan");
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

describe("formatScanTitle", () => {
  test("gives the word Scan, the day, the month, the year and the time (owner answer Q12)", () => {
    expect(formatScanTitle(new Date("2026-12-09T13:02:00Z"), berlinWinter)).toBe(
      "Scan 9 Dec 2026, 14:02",
    );
  });

  test("always gives the year, also in the current year", () => {
    expect(formatScanTitle(new Date("2026-01-05T08:09:00Z"), utc)).toBe("Scan 5 Jan 2026, 08:09");
  });

  test("uses the day and the year of the phone's zone", () => {
    expect(formatScanTitle(new Date("2026-12-31T23:30:00Z"), berlinWinter)).toBe(
      "Scan 1 Jan 2027, 00:30",
    );
    expect(formatScanTitle(new Date("2027-01-01T02:00:00Z"), bogota)).toBe(
      "Scan 31 Dec 2026, 21:00",
    );
  });
});

describe("formatUnsavedPages", () => {
  test("says how many pages are not saved, with the singular for one page", () => {
    expect(formatUnsavedPages(1)).toBe("1 page is not saved.");
    expect(formatUnsavedPages(3)).toBe("3 pages are not saved.");
  });
});
