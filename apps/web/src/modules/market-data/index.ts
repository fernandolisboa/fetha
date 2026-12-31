export {
  allGaps,
  freshness,
  gaps,
  latestIngestedSession,
  latestSession,
  optionRegistryBehindSince,
  type SourceFreshness,
} from "./freshness";
export {
  closeFreshnessKind,
  sessionDateToDisplayDate,
  type CloseFreshness,
} from "./close-freshness";
export {
  continueIvIndexBackfill,
  ingest,
  isOffCriticalPathSource,
  type IngestOptions,
  type IngestOutcome,
  type SourceOutcome,
} from "./ingest";
export { loadCandleSeries, loadCandleView } from "./candle-series";
export { loadAssetReading } from "./asset-reading";
export { buildRadarView, radarUniverse, type LiquidityRule } from "./radar-view";
export {
  buildChartOutcomesView,
  buildChartReadingView,
  mostTradedTickers,
} from "./chart-reading-view";
export { buildRelativeStrengthView, mostTradedStocks } from "./relative-strength-view";
export { VOLUME_WINDOW_SESSIONS } from "./volume-window";
export { AssetReadingChips, AssetReadingPanel } from "./components/asset-reading";
export {
  calendarUpTo,
  cdiPointsInRange,
  firstTradingSession,
  loadMarketView,
  loadMarketViewWithCalendarVersion,
  nthTradingSessionAfter,
  previousTradingSession,
  tradingSessionForDate,
  tradingSessionOnOrAfter,
  type MarketViewWithCalendarVersion,
} from "./market-view";
// Market data is read-only to user-facing code (CLAUDE.md principle 5):
// upsertDailyCandles/upsertTradingSessions stay module-private: candles are
// written only from ./ingest and ./candle-history (the hand-started load of
// old daily candles), and tests that need to seed rows import the repository
// path directly (see watchlist/actions.integration.test.ts).
export {
  candleSessionBoundsInRange,
  firstClosesFrom,
  latestCandle,
  recentDailyCloses,
  searchInstruments,
  type CandleRow,
  type InstrumentSearchResult,
} from "./repositories/candle-repository";
export { CandleChart, type CandleDrawing } from "./components/candle-chart";
export { CandleFormToggle } from "./components/candle-form-toggle";
export { marketDataStrings, t } from "./strings";
export {
  buildOperationMarketView,
  corporateActionFactorsForUnderlying,
  MarketViewTooLargeError,
  MarketViewUnavailableError,
  type BuildOperationMarketViewOptions,
} from "./market-view";
export {
  expiryByTicker,
  firstOptionPriceSession,
  latestExpiredTradedSeries,
  optionChainForUnderlying,
  optionSeriesDetail,
  optionSeriesForFills,
  seriesKey,
  type ChainSeries,
  type OptionSeriesDetail,
  type OptionSeriesPrice,
  type OptionSeriesSearchResult,
  type ResolvedOptionSeries,
} from "./repositories/option-repository";
export { buildPortfolioMarketView } from "./portfolio-view";
export {
  countSessionsClosedAfter,
  latestSessionOnOrBefore,
  nthSessionBefore,
  sessionBefore,
} from "./repositories/calendar-repository";
export { filterToMonthlyExpiries, isB3MonthlyExpiry } from "./monthly-expiry";
export { filterToTradedSeries, tradedTickersAt } from "./traded-series";
export { OptionSeriesQuote, OptionSeriesSummary } from "./components/option-series-summary";
export { optionSeriesSnapshot, type OptionSeriesSnapshot } from "./option-series-snapshot";
export { isSeriesExpired } from "./series-expiry";
export { isSpotComparable } from "./moneyness";
export { CONTRACT_SIZE } from "./contract-size";
export { searchOptionSeriesAction } from "./actions";
export { searchOptionSeriesForUser, type SearchOptionSeriesResult } from "./option-series-search";
export { OptionSeriesPricesTable } from "./components/option-series-prices-table";
export { ClosingChainPanel, ClosingChainSkeleton } from "./components/closing-chain-panel";
export { OptionSeriesHistoryCharts } from "./components/option-series-history-charts";
export { optionSeriesHistory, type OptionSeriesHistoryPoint } from "./option-series-history";
export {
  recordCorporateActionFactorAction,
  type RecordCorporateActionFactorResult,
} from "./corporate-action-actions";
export {
  recentCorporateActionFactorsList,
  type RecentCorporateActionFactor,
} from "./corporate-action-queries";
export { CorporateActionPanel } from "./components/corporate-action-panel";
export {
  exchangeRateHref,
  exchangeRatePairCode,
  isExchangeRatePair,
  matchExchangeRates,
  type ExchangeRateSearchHit,
} from "./exchange-rate-match";
export { exchangeRatePairSchema, type ExchangeRatePair } from "./adapters/bacen-sgs/schema";
export { RateLineChart, type RatePoint } from "./components/rate-line-chart";
export { priceQuote } from "./price-quote";
export { QuoteLine } from "./components/quote-line";
export { ExchangeRateChart } from "./components/exchange-rate-chart";
export { ExchangeRateReadingPanel } from "./components/exchange-rate-reading-panel";
export { readExchangeRates } from "./exchange-rate-reading";
export { DollarValuationPanel } from "./components/dollar-valuation-panel";
export { dollarRecord } from "./dollar-record";
export { readDollarValuation } from "./dollar-valuation";
export {
  averageSentence,
  dollarRecordSentences,
  lagSentence,
  highestSentence,
  interestSentences,
  lowestSentence,
  missingValuationSentence,
  recentSentence,
  sinceStartStandsSentence,
  verdictSentence,
} from "./exchange-rate-valuation-sentences";
export { loadExpectedRange, loadSessionsAhead, readExpectedExchangeRate } from "./expected-range";
export { ExpectedRangePanel } from "./components/expected-range-panel";
export { expectedRangeProjection } from "./expected-range-projection";
export {
  bandText,
  horizonHeading,
  missingSentence,
  optionsSentences,
  priceText as expectedRangePriceText,
  recordPeriod,
  recordRows,
  outdatedSentence,
  subtitleSentence,
  untilDate,
  volatilityText,
  type ExpectedRangeSource,
} from "./expected-range-sentences";
export {
  distanceFrom,
  levelsNearestFirst,
  missingTrendSentence,
  recordSentences,
  trendSentences,
  zonePositionSentence,
  zoneSentence,
} from "./exchange-rate-sentences";
export {
  exchangeRateSeries,
  latestExchangeRate,
  latestExchangeRateAt,
  type ExchangeRateRow,
} from "./repositories/exchange-rate-repository";
export { companyFilingsForInstrument, type CompanyFilingsView } from "./company-filing-queries";
// `marketIndexes` and `marketIndexTickersForQuery` are used only inside `market-data` itself
// (`ingest.ts`, `candle-repository.ts`), through a direct relative import, not this barrel.
export { ibovespa, isMarketIndex } from "./market-index";
export { CompanyFilingsList } from "./components/company-filings-list";
export {
  companiesOfTickers,
  filingsOfCompaniesSince,
  type CompanyFilingOfCompany,
  type CompanyOfTicker,
} from "./repositories/company-filing-repository";
export { companyStatementsForSnapshot } from "./repositories/company-statement-repository";
export type { CompanySectorEntry, CompanyStatement } from "./adapters/cvm/schema";
// The Magic Formula's inputs besides statements and candles (docs/adr/0087):
// shared reference data, read whole by the nightly snapshot.
export {
  allListedShares,
  listedShareTickersAmong,
  newestListedShareSession,
} from "./repositories/listed-share-repository";
export { buildCompanyFundamentalsView } from "./fundamentals-view";
export type { ListedShare } from "./adapters/b3-instruments/schema";
export {
  allCompanySectors,
  allCompanyTickers,
  type CompanyTickerRow,
} from "./repositories/company-filing-repository";
export type { CompanySector, ListedShareClass } from "./schema";
export type { CashDistributionKind } from "./schema";
// Proventos (docs/adr/0091): shared, read-only reference data for the paper
// portfolio and the Carteira panel, both phase 2.
export {
  distributionsForTickers,
  type CashDistributionRecord,
} from "./repositories/cash-distribution-repository";
export { cdiBenchmark, cdiRatesInto } from "./cdi-benchmark";
export { cdiAnnualRatesForSessions } from "./cdi-curve-query";
export { latestSeriesByTicker, seriesFactsOf, type OptionSeriesFacts } from "./series-facts";
