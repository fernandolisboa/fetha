import { instantSchema, sessionDateSchema, type SessionDate, type Ticker } from "@fetha/contracts";
import {
  engine,
  expectedRangeThresholds,
  type ExpectedRange,
  type MarketView,
} from "@fetha/engine";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";

import { buildChartOutcomesView } from "./chart-reading-view";
import { toEngineIvIndexPoint } from "./market-view";
import { sessionsFrom } from "./repositories/calendar-repository";
import type { ExchangeRateRow } from "./repositories/exchange-rate-repository";
import { ivIndexPointsInRange } from "./repositories/iv-index-repository";

const SESSIONS_AHEAD = Math.max(...expectedRangeThresholds.horizons);
// Sessions the newest candle may trail the calendar by, on top of the age the engine accepts for
// an index point.
const INGESTION_LAG_SESSIONS = 5;
const IV_SESSIONS_BACK = expectedRangeThresholds.impliedMaximumAge + INGESTION_LAG_SESSIONS;

export async function buildExpectedRangeView(
  db: Database,
  ticker: Ticker,
  at: Date,
): Promise<MarketView> {
  const view = await buildChartOutcomesView(db, [ticker], at);
  const newest = view.candles.at(-1)?.session;
  const end = view.calendar.at(-1)?.date;
  if (!newest || !end) return view;
  const newestAt = view.calendar.findIndex((session) => session.date === newest);
  const from = view.calendar[Math.max(0, newestAt - IV_SESSIONS_BACK)]?.date ?? newest;
  const points = await ivIndexPointsInRange(db, [ticker], from, end);
  return { ...view, impliedVolatilityIndex: points.map(toEngineIvIndexPoint) };
}

export async function loadExpectedRange(
  db: Database,
  ticker: Ticker,
  now: Date = new Date(),
): Promise<ExpectedRange | null> {
  try {
    const view = await buildExpectedRangeView(db, ticker, now);
    const result = await engine.expectedRange({
      source: "asset",
      view,
      ticker,
      at: instantSchema.parse(now.toISOString()),
    });
    if (result.ok) return result.value;
    console.error("expectedRange failed", { ticker, code: result.error.code });
  } catch (error) {
    console.error("expectedRange view failed", safeDbErrorMessage(error));
  }
  return null;
}

export async function readExpectedExchangeRate(
  rows: readonly ExchangeRateRow[],
  at: Date,
): Promise<ExpectedRange | null> {
  try {
    const result = await engine.expectedRange({
      source: "exchange_rate",
      rates: rows.map(({ date, asOf, rate }) => ({
        date,
        asOf: instantSchema.parse(asOf.toISOString()),
        rate,
      })),
      at: instantSchema.parse(at.toISOString()),
    });
    if (result.ok) return result.value;
    console.error("expectedRange failed", { code: result.error.code });
  } catch (error) {
    console.error("expectedRange failed", { error });
  }
  return null;
}

// The B3 sessions the longest range reaches, or none when the stored calendar stops short: a
// horizon then has no date and the chart draws nothing.
export async function loadSessionsAhead(
  db: Database,
  session: SessionDate | null,
): Promise<SessionDate[]> {
  if (session === null) return [];
  try {
    const rows = await sessionsFrom(db, session);
    const ahead = rows.filter((row) => row.date > session).slice(0, SESSIONS_AHEAD);
    return ahead.length < SESSIONS_AHEAD
      ? []
      : ahead.map((row) => sessionDateSchema.parse(row.date));
  } catch (error) {
    console.error("sessions ahead read failed", safeDbErrorMessage(error));
    return [];
  }
}
