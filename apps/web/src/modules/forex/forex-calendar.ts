import type { SessionDate } from "@fetha/contracts";

import type { ForexTimeframe } from "./forex-types";

// The forex week and day by market convention: open Sunday 17:00 New York, close Friday 17:00,
// each session ending at 17:00 New York and dated by that close; no session on Dec 25 or Jan 1.
// A stub of the engine's `forexCalendar` (#413): once it is on main, these answer from it.

const HOUR_MS = 60 * 60 * 1000;

const newYorkParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

function inNewYork(at: Date): { date: string; hour: number; weekday: string } {
  const parts = Object.fromEntries(
    newYorkParts.formatToParts(at).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year ?? ""}-${parts.month ?? ""}-${parts.day ?? ""}`,
    hour: Number(parts.hour),
    weekday: parts.weekday ?? "",
  };
}

// New York's offset is a whole number of hours and its DST switch falls on Sunday 02:00, inside
// the weekend close, so counting hours back to the last 17:00 never straddles one.
function hoursSinceRoll(at: Date): number {
  return (inNewYork(at).hour + 7) % 24;
}

export function isForexMarketOpen(at: Date): boolean {
  const { weekday, hour } = inNewYork(at);
  if (weekday === "Sat") return false;
  if (weekday === "Fri") return hour < 17;
  if (weekday === "Sun") return hour >= 17;
  return true;
}

export function forexSessionOf(at: Date): SessionDate {
  return inNewYork(new Date(at.getTime() + 7 * HOUR_MS)).date;
}

export function isForexHoliday(session: SessionDate): boolean {
  const monthDay = session.slice(5);
  return monthDay === "12-25" || monthDay === "01-01";
}

// Whether a provider's hourly bar opening at `at` belongs to a forex session at all.
export function isForexTradingHour(at: Date): boolean {
  return isForexMarketOpen(at) && !isForexHoliday(forexSessionOf(at));
}

// The open of the newest hourly bar that has closed by `now`.
export function latestClosedHourlyBar(now: Date): Date {
  let bar = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS - HOUR_MS);
  while (!isForexTradingHour(bar)) {
    bar = new Date(bar.getTime() - HOUR_MS);
  }
  return bar;
}

export function periodHours(timeframe: ForexTimeframe): number {
  switch (timeframe) {
    case "60m":
      return 1;
    case "240m":
      return 4;
    case "D1":
      return 24;
  }
}

// The open of the `timeframe` bar holding the hour that opens at `at`: 240m bars open at 17, 21,
// 01, 05, 09 and 13 New York, D1 bars at 17:00.
export function periodOpen(at: Date, timeframe: ForexTimeframe): Date {
  const back = hoursSinceRoll(at) % periodHours(timeframe);
  return new Date(at.getTime() - back * HOUR_MS);
}
