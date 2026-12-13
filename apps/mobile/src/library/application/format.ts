/** Gives the offset of the phone's zone from UTC at an instant, in minutes. East of UTC is positive. */
export type UtcOffsetAt = (instant: Date) => number;

// Three letters for each month. The app gives its own names so that the text is the same on each system.
const monthNames = "JanFebMarAprMayJunJulAugSepOctNovDec";

/** Moves the instant by the zone offset. Read the result with the `getUTC*` functions. */
function toLocal(instant: Date, utcOffsetAt: UtcOffsetAt) {
  return new Date(instant.getTime() + utcOffsetAt(instant) * 60_000);
}

export function formatPageCount(pageCount: number) {
  return pageCount === 1 ? "1 page" : `${pageCount} pages`;
}

/** The Library message for an interrupted batch, for example "3 pages are not saved." */
export function formatUnsavedPages(pageCount: number) {
  return pageCount === 1 ? "1 page is not saved." : `${pageCount} pages are not saved.`;
}

export function formatDayMonth(instant: Date, utcOffsetAt: UtcOffsetAt) {
  const local = toLocal(instant, utcOffsetAt);
  const month = local.getUTCMonth() * 3;

  return `${local.getUTCDate()} ${monthNames.slice(month, month + 3)}`;
}

/** Gives the day and the month. Adds the year when it is not the year of `now`. */
export function formatDay(instant: Date, now: Date, utcOffsetAt: UtcOffsetAt) {
  const dayMonth = formatDayMonth(instant, utcOffsetAt);
  const year = toLocal(instant, utcOffsetAt).getUTCFullYear();

  return year === toLocal(now, utcOffsetAt).getUTCFullYear() ? dayMonth : `${dayMonth} ${year}`;
}

export function formatTime(instant: Date, utcOffsetAt: UtcOffsetAt) {
  const local = toLocal(instant, utcOffsetAt);
  const hours = String(local.getUTCHours()).padStart(2, "0");
  const minutes = String(local.getUTCMinutes()).padStart(2, "0");

  return `${hours}:${minutes}`;
}

/**
 * Gives the default title of a new document (owner answer Q12), for example
 * "Scan 9 Dec 2026, 14:02". The title always has the year, because it does not change later.
 */
export function formatScanTitle(instant: Date, utcOffsetAt: UtcOffsetAt) {
  const year = toLocal(instant, utcOffsetAt).getUTCFullYear();

  return `Scan ${formatDayMonth(instant, utcOffsetAt)} ${year}, ${formatTime(instant, utcOffsetAt)}`;
}

export function isSameDay(a: Date, b: Date, utcOffsetAt: UtcOffsetAt) {
  const day = (instant: Date) => toLocal(instant, utcOffsetAt).toISOString().slice(0, 10);

  return day(a) === day(b);
}
