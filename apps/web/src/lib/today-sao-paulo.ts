import { instantSchema, sessionDateSchema, type Instant, type SessionDate } from "@fetha/contracts";

const TIME_ZONE = "America/Sao_Paulo";

const isoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// São Paulo, the app's one time zone, has been on a fixed UTC-3 since Brazil
// dropped DST in 2019: its days start at 03:00 UTC.
const START_OF_DAY_UTC = "T03:00:00.000Z";

// "Today" as a plain calendar date in São Paulo. A bare `new Date()` day would
// read "today" as a day that has not started yet in São Paulo between 21:00
// and 24:00 UTC.
export function todaySaoPauloDate(now: Date = new Date()): SessionDate {
  return sessionDateSchema.parse(isoDateFormatter.format(now));
}

export function startOfDaySaoPaulo(date: string): Instant {
  return instantSchema.parse(`${date}${START_OF_DAY_UTC}`);
}
