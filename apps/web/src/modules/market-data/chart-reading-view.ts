import type { Ticker } from "@fetha/contracts";
import { chartReadingThresholds, type MarketView } from "@fetha/engine";

import type { Database } from "@/db/client";

import { marketIndexes } from "./market-index";
import {
  emptyMarketView,
  toEngineCandle,
  toEngineCorporateActions,
  toTradingSession,
} from "./market-view";
import {
  latestSessionOnOrBefore,
  recentSessions,
  sessionByDate,
  sessionsInRange,
} from "./repositories/calendar-repository";
import {
  candleSessionBoundsInRange,
  candlesAtOrBefore,
  candlesInSessionRange,
  tickersByFinancialVolume,
} from "./repositories/candle-repository";
import {
  corporateActionsForTicker,
  corporateActionsForTickers,
} from "./repositories/corporate-action-repository";
import { VOLUME_WINDOW_SESSIONS } from "./volume-window";

// One ticker's view for `engine.chartReadings` (ADR-0094). The calendar ends at the newest candle
// visible at `at`, not at `at`: the engine reads at that candle, and needs `requiredSessions`
// sessions ending there even when ingestion lags.
export async function buildChartReadingView(
  db: Database,
  ticker: Ticker,
  at: Date,
): Promise<MarketView> {
  const [newest] = await candlesAtOrBefore(db, [ticker], at, 1);
  const trading = newest && (await sessionByDate(db, newest.session));
  if (!trading) return emptyMarketView();

  const sessionRows = await recentSessions(
    db,
    trading.close,
    chartReadingThresholds.requiredSessions,
  );
  const fromSession = sessionRows[0]?.date;
  if (!fromSession) return emptyMarketView();

  const [candleRows, corporateActionRows] = await Promise.all([
    candlesInSessionRange(db, [ticker], fromSession, trading.date),
    corporateActionsForTicker(db, ticker),
  ]);
  return {
    ...emptyMarketView(),
    calendar: sessionRows.map(toTradingSession),
    candles: candleRows.map(toEngineCandle),
    corporateActions: toEngineCorporateActions(corporateActionRows),
  };
}

// Everything those tickers have through `at`, for `engine.chartReadingOutcomes`.
export async function buildChartOutcomesView(
  db: Database,
  tickers: readonly Ticker[],
  at: Date,
): Promise<MarketView> {
  const last = await latestSessionOnOrBefore(db, at);
  if (!last) return emptyMarketView();
  const bounds = await candleSessionBoundsInRange(db, [...tickers], {
    from: "0001-01-01",
    to: last.date,
  });
  if (!bounds) return emptyMarketView();

  const [sessionRows, candleRows, corporateActionRows] = await Promise.all([
    sessionsInRange(db, new Date(`${bounds.first}T00:00:00.000Z`), at),
    candlesInSessionRange(db, [...tickers], bounds.first, bounds.last),
    corporateActionsForTickers(db, tickers),
  ]);
  return {
    ...emptyMarketView(),
    calendar: sessionRows.map(toTradingSession),
    candles: candleRows.map(toEngineCandle),
    corporateActions: toEngineCorporateActions(corporateActionRows),
  };
}

// The `limit` tickers with the most financial volume over the month of sessions ending at
// `session`, market indexes left out.
export async function mostTradedTickers(
  db: Database,
  session: string,
  limit: number,
): Promise<Ticker[]> {
  const trading = await sessionByDate(db, session);
  if (!trading) return [];
  const window = await recentSessions(db, trading.close, VOLUME_WINDOW_SESSIONS);
  return tickersByFinancialVolume(db, {
    fromSession: window[0]?.date ?? session,
    toSession: session,
    excluding: marketIndexes.map((index) => index.ticker),
    limit,
  });
}
