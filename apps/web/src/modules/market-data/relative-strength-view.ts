import type { Ticker } from "@fetha/contracts";
import { chartReadingThresholds, relativeStrengthThresholds, type MarketView } from "@fetha/engine";

import type { Database } from "@/db/client";

import {
  emptyMarketView,
  toEngineCandle,
  toEngineCorporateActions,
  toTradingSession,
} from "./market-view";
import { recentSessions, sessionByDate } from "./repositories/calendar-repository";
import { candlesInSessionRange, stocksByFinancialVolume } from "./repositories/candle-repository";
import { corporateActionsForTickers } from "./repositories/corporate-action-repository";
import { VOLUME_WINDOW_SESSIONS } from "./volume-window";

// The formation window, the age a close may have and, before them, the sessions the price-jump
// rule looks back (ADR-0094) with one to spare.
const VIEW_SESSIONS =
  relativeStrengthThresholds.formationSessions +
  1 +
  relativeStrengthThresholds.maximumAge +
  chartReadingThresholds.priceJumpRangeSessions +
  1;

// The `limit` companies with the most financial volume over the month of sessions ending at
// `session`, each by its most traded share or unit.
export async function mostTradedStocks(
  db: Database,
  session: string,
  limit: number,
): Promise<Ticker[]> {
  const trading = await sessionByDate(db, session);
  if (!trading) return [];
  const window = await recentSessions(db, trading.close, VOLUME_WINDOW_SESSIONS);
  return stocksByFinancialVolume(db, {
    fromSession: window[0]?.date ?? session,
    toSession: session,
    limit,
  });
}

export async function buildRelativeStrengthView(
  db: Database,
  tickers: readonly Ticker[],
  session: string,
): Promise<MarketView> {
  const trading = await sessionByDate(db, session);
  if (!trading) return emptyMarketView();
  const sessionRows = await recentSessions(db, trading.close, VIEW_SESSIONS);
  const fromSession = sessionRows[0]?.date;
  if (!fromSession) return emptyMarketView();
  const [candleRows, corporateActionRows] = await Promise.all([
    candlesInSessionRange(db, [...tickers], fromSession, session),
    corporateActionsForTickers(db, tickers),
  ]);
  return {
    ...emptyMarketView(),
    calendar: sessionRows.map(toTradingSession),
    candles: candleRows.map(toEngineCandle),
    corporateActions: toEngineCorporateActions(corporateActionRows),
  };
}
