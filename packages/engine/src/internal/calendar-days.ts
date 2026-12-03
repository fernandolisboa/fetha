import type { SessionDate } from "@fetha/contracts";

const MS_PER_DAY = 86_400_000;

const dateMs = (date: SessionDate): number => Date.parse(`${date}T00:00:00.000Z`);

export function daysBetween(start: SessionDate, end: SessionDate): number {
  return (dateMs(end) - dateMs(start)) / MS_PER_DAY;
}

export function addDays(date: SessionDate, days: number): SessionDate {
  return new Date(dateMs(date) + days * MS_PER_DAY).toISOString().slice(0, 10);
}
