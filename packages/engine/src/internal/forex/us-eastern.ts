import type { Instant, SessionDate } from "@fetha/contracts";

const MS_PER_DAY = 86_400_000;

export type DateParts = { year: number; month: number; day: number };

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function parseSessionDate(date: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

// `Date.UTC` reads a year from 0 to 99 as 1900 plus it; `setUTCFullYear` does not.
function epochDayOf(date: SessionDate): number {
  const parts = parseSessionDate(date);
  if (!parts) return Number.NaN;
  const utc = new Date(0);
  utc.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  return utc.getTime() / MS_PER_DAY;
}

function dateOfEpochDay(epochDay: number): SessionDate {
  return new Date(epochDay * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(date: SessionDate, delta: number): SessionDate {
  return dateOfEpochDay(epochDayOf(date) + delta);
}

// 0 = Sunday .. 6 = Saturday, computed from the epoch day (1970-01-01, a Thursday) rather than
// `Date#getUTCDay`, so every call in this module stays plain integer arithmetic.
function weekdayOf(date: SessionDate): number {
  return (((epochDayOf(date) + 4) % 7) + 7) % 7;
}

export function isUsWeekday(date: SessionDate): boolean {
  const weekday = weekdayOf(date);
  return weekday >= 1 && weekday <= 5;
}

const rolloverWeekdayNames = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;
export type RolloverWeekday = (typeof rolloverWeekdayNames)[number];

export function rolloverWeekdayOf(date: SessionDate): RolloverWeekday {
  const weekday = weekdayOf(date);
  const name = rolloverWeekdayNames[weekday - 1];
  if (!name) throw new Error(`us-eastern: ${date} is not a Monday-to-Friday date`);
  return name;
}

// The Sunday on or after `year-month-day`: within any run of 7 consecutive calendar days
// there is exactly one Sunday, so this also finds "the nth Sunday of a month" (seed day 1,
// then step forward 7 days `n - 1` times) and "the last Sunday of a month" (seed `lastDay - 6`).
function sundayOnOrAfter(year: number, month: number, day: number): SessionDate {
  const seed = `${String(year)}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const weekday = weekdayOf(seed);
  return addDays(seed, (7 - weekday) % 7);
}

function nthSundayOfMonth(year: number, month: number, n: number): SessionDate {
  return addDays(sundayOnOrAfter(year, month, 1), (n - 1) * 7);
}

function lastSundayOfMonth(year: number, month: number): SessionDate {
  return sundayOnOrAfter(year, month, daysInMonth(year, month) - 6);
}

// ADR-0083 section 1: DST since 2007 runs from the second Sunday of March to the first Sunday
// of November; from 1987 to 2006 it ran from the first Sunday of April to the last Sunday of
// October. Both switches happen at 02:00 local on a Sunday, so by 17:00 local the switch that
// day has already taken effect: `start` reads as already-in-DST, `end` as already-back-to-
// standard-time, which is exactly the half-open `start <= date < end` the ADR states. Years
// before 1987 are outside the engine's supported range (`forexCalendar` rejects them); this
// falls back to the 1987-2006 rule rather than branch on an input never exercised.
function dstBoundaries(year: number): { start: SessionDate; end: SessionDate } {
  if (year >= 2007) {
    return { start: nthSundayOfMonth(year, 3, 2), end: nthSundayOfMonth(year, 11, 1) };
  }
  return { start: nthSundayOfMonth(year, 4, 1), end: lastSundayOfMonth(year, 10) };
}

export function isDaylightSavingAt17(date: SessionDate): boolean {
  const year = Number(date.slice(0, 4));
  const { start, end } = dstBoundaries(year);
  return date >= start && date < end;
}

// 17:00 New York on `date`, as an Instant: UTC-4 (21:00Z) while daylight saving is in force at
// that hour, UTC-5 (22:00Z) otherwise. Both land on the same UTC calendar day, so no carry.
export function newYork17ToInstant(date: SessionDate): Instant {
  const utcHour = isDaylightSavingAt17(date) ? 21 : 22;
  return `${date}T${String(utcHour).padStart(2, "0")}:00:00.000Z`;
}
