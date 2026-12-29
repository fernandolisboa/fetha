// A client-safe barrel: the market-data module's default entry point
// (`@/modules/market-data`) also re-exports repositories and ingest code
// that import `@/db/client` and other server-only modules. A "use client"
// component needs types like `InstrumentSearchResult` without dragging that
// server graph into its bundle.
export type { InstrumentSearchResult } from "./repositories/candle-repository";
export {
  closeFreshnessKind,
  sessionDateToDisplayDate,
  type CloseFreshness,
} from "./close-freshness";
export {
  exchangeRateHref,
  exchangeRatePairCode,
  isExchangeRatePair,
  matchExchangeRates,
  type ExchangeRateSearchHit,
} from "./exchange-rate-match";
// `marketIndexes` and `marketIndexTickersForQuery` are used only inside `market-data` itself
// (`ingest.ts`, `candle-repository.ts`), through a direct relative import, not this barrel.
export { ibovespa, isMarketIndex } from "./market-index";
export { bankDaysWithoutSession } from "./adapters/anbima-calendar/parser";
// The module's own locale choice (`t`), plain data with no server imports:
// safe for a client component that needs exchangeRate.pairLabel (#305).
export { t as marketDataT } from "./strings";
export { chartModes, type ChartMode } from "./chart-mode";
export { expectedRangeProjection, type ExpectedRangeProjection } from "./expected-range-projection";
export { AssetReadingChips } from "./components/asset-reading";
export { CandleChart, type CandleDrawing } from "./components/candle-chart";
export { CandleFormToggle } from "./components/candle-form-toggle";
export { ChartModeToggle, useChartMode } from "./components/chart-mode-toggle";
export { distanceToSpot, moneyness, type Moneyness } from "./moneyness";
