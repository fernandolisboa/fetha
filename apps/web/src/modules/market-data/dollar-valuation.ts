import { decimalStringSchema, instantSchema, sessionDateSchema } from "@fetha/contracts";
import { engine, type DatedRate, type ExchangeRateValuation } from "@fetha/engine";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";

import {
  latestUsOvernightRate,
  realDollarIndex,
} from "./repositories/exchange-rate-context-repository";
import type { ExchangeRateRow } from "./repositories/exchange-rate-repository";
import { latestMacroPointAtOrBefore } from "./repositories/macro-repository";

// A rate older than this would price a break-even nobody can get today.
const MAXIMUM_RATE_AGE_DAYS = 15;
const DAY_MS = 86_400_000;

const isFresh = (date: string, today: string): boolean =>
  (Date.parse(today) - Date.parse(date)) / DAY_MS <= MAXIMUM_RATE_AGE_DAYS;

async function currentInterest(
  db: Database,
  now: Date,
): Promise<{ domestic: DatedRate; foreign: DatedRate } | null> {
  const today = todaySaoPauloDate(now);
  const [cdi, foreign] = await Promise.all([
    latestMacroPointAtOrBefore(db, "cdi", now),
    latestUsOvernightRate(db, today),
  ]);
  if (!cdi || !foreign || !isFresh(cdi.date, today) || !isFresh(foreign.date, today)) return null;
  return {
    domestic: {
      date: sessionDateSchema.parse(cdi.date),
      annualRate: decimalStringSchema.parse(cdi.annualRate),
    },
    foreign,
  };
}

// Of the dollar's PTAX only: the index is Bacen's real dollar rate.
export async function readDollarValuation(
  db: Database,
  rows: readonly ExchangeRateRow[],
  now: Date,
): Promise<ExchangeRateValuation | null> {
  try {
    const [realIndex, interest] = await Promise.all([
      realDollarIndex(db),
      currentInterest(db, now),
    ]);
    const result = await engine.exchangeRateValuation({
      rates: rows.map(({ date, asOf, rate }) => ({
        date,
        asOf: instantSchema.parse(asOf.toISOString()),
        rate,
      })),
      realIndex,
      interest,
      at: instantSchema.parse(now.toISOString()),
    });
    if (result.ok) return result.value;
    console.error("exchangeRateValuation failed", { code: result.error.code });
  } catch (error) {
    console.error("exchangeRateValuation failed", safeDbErrorMessage(error));
  }
  return null;
}
