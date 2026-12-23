import { instantSchema, sessionDateSchema, type SessionDate, type Ticker } from "@fetha/contracts";
import {
  engine,
  expectedRangeThresholds,
  type ExpectedRange,
  type MarketView,
} from "@fetha/engine";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";

import { buildChartOutcomesView } from "./chart-reading-view";
import { toEngineIvIndexPoint } from "./market-view";
import { sessionsFrom } from "./repositories/calendar-repository";
import type { ExchangeRateRow } from "./repositories/exchange-rate-repository";
import { ivIndexPointsInRange } from "./repositories/iv-index-repository";

const SESSIONS_AHEAD = Math.max(...expectedRangeThresholds.horizons);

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
  const from =
    view.calendar[Math.max(0, newestAt - expectedRangeThresholds.impliedMaximumAge)]?.date ??
    newest;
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

async function sessionsAfter(db: Database, session: SessionDate): Promise<SessionDate[]> {
  try {
    const rows = await sessionsFrom(db, session);
    return rows
      .filter((row) => row.date > session)
      .slice(0, SESSIONS_AHEAD)
      .map((row) => sessionDateSchema.parse(row.date));
  } catch (error) {
    console.error("sessions ahead read failed", safeDbErrorMessage(error));
    return [];
  }
}

// The B3 sessions the longest range reaches, or none when the stored calendar stops short: a
// horizon then has no date and the chart draws nothing.
export async function loadSessionsAhead(
  db: Database,
  session: SessionDate | null,
): Promise<SessionDate[]> {
  if (session === null) return [];
  const ahead = await sessionsAfter(db, session);
  return ahead.length < SESSIONS_AHEAD ? [] : ahead;
}

// An asset whose shortest horizon is already past has stopped trading: it gets no future session.
export async function loadAssetSessionsAhead(
  db: Database,
  session: SessionDate | null,
  now: Date,
): Promise<{ ahead: SessionDate[]; stoppedSince: SessionDate | null }> {
  if (session === null) return { ahead: [], stoppedSince: null };
  const ahead = await sessionsAfter(db, session);
  const shortest = ahead[expectedRangeThresholds.horizons[0] - 1];
  if (shortest && shortest < todaySaoPauloDate(now)) return { ahead: [], stoppedSince: session };
  return { ahead: ahead.length < SESSIONS_AHEAD ? [] : ahead, stoppedSince: null };
}
