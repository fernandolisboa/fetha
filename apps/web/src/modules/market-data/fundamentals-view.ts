import type { Ticker } from "@fetha/contracts";
import { companyFundamentalsThresholds, type MarketView } from "@fetha/engine";

import type { Database } from "@/db/client";

import {
  emptyMarketView,
  toEngineCandle,
  toEngineCorporateActions,
  toTradingSession,
} from "./market-view";
import { recentSessions } from "./repositories/calendar-repository";
import { candlesInSessionRange } from "./repositories/candle-repository";
import { corporateActionsForTickers } from "./repositories/corporate-action-repository";

// `engine.companyFundamentals`' view (docs/adr/0087): the liquidity window's sessions closed by
// `at`, every listed ticker's D1 candles over them, and all of those tickers' corporate-action
// factors, since one with an ex-date after a registry count's session voids that count however
// old the count is. One query each, whatever the number of tickers.
export async function buildCompanyFundamentalsView(
  db: Database,
  tickers: readonly Ticker[],
  at: Date,
): Promise<MarketView> {
  const sessions = await recentSessions(
    db,
    at,
    companyFundamentalsThresholds.liquidityWindowSessions,
  );
  const fromSession = sessions[0]?.date;
  const toSession = sessions.at(-1)?.date;
  if (!fromSession || !toSession) {
    return emptyMarketView();
  }
  const [candleRows, factorRows] = await Promise.all([
    candlesInSessionRange(db, [...tickers], fromSession, toSession),
    corporateActionsForTickers(db, tickers),
  ]);
  return {
    ...emptyMarketView(),
    calendar: sessions.map(toTradingSession),
    candles: candleRows.map(toEngineCandle),
    corporateActions: toEngineCorporateActions(factorRows),
  };
}
