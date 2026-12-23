import type {
  AssetReading,
  AssetReadingInput,
  BacktestProgress,
  Capabilities,
  ChartReadingOutcomes,
  ChartReadingOutcomesInput,
  ChartReadings,
  ChartReadingsInput,
  CompanyFundamentalsInput,
  CompanyFundamentalsReading,
  CompanyRanking,
  DataWindow,
  DataWindowInput,
  Engine,
  EvaluateStrategyInput,
  Evaluation,
  ExchangeRateReading,
  ExchangeRateReadingInput,
  ExchangeRateValuation,
  ExchangeRateValuationInput,
  ExpectedRange,
  ExpectedRangeInput,
  FillAt,
  FillAtInput,
  ForexAccountValuation,
  ForexCalendar,
  ForexBacktestRun,
  ForexCalendarInput,
  ForexOperationPricing,
  ImpliedVolatilityIndex,
  ImpliedVolatilityIndexInput,
  IndicatorSeries,
  IndicatorsInput,
  MarkForexAccountInput,
  MarketView,
  MarkToMarketInput,
  OperationPricing,
  PortfolioValuation,
  PriceForexOperationInput,
  PriceOperationInput,
  ProposeRebalanceInput,
  ProposeSettlementInput,
  RankCompaniesInput,
  Provenance,
  RebalanceProposal,
  RelativeStrength,
  RelativeStrengthInput,
  Result,
  RunBacktestInput,
  RunForexBacktestInput,
  Score,
  ScoreInput,
  SettlementProposal,
} from "./api";
import { ENGINE_VERSION, pricingModels } from "./api";
import { computeAssetReading } from "./internal/asset-reading";
import { capabilities as computeCapabilities } from "./internal/capabilities";
import { computeChartReadingOutcomes } from "./internal/chart/chart-reading-outcomes";
import { computeChartReadings } from "./internal/chart/chart-readings";
import { computeCompanyFundamentals } from "./internal/company-fundamentals";
import { dataWindow as computeDataWindow } from "./internal/data-window";
import { evaluateStrategy as computeEvaluateStrategy } from "./internal/evaluate-strategy";
import { computeExchangeRateReading } from "./internal/exchange-rate-reading";
import { computeExchangeRateValuation } from "./internal/exchange-rate-valuation";
import { computeExpectedRange } from "./internal/expected-range/expected-range";
import { fillCosts as computeFillCosts, slippedOptionPrice } from "./internal/fill-pricing";
import { computeForexBacktestRun } from "./internal/forex/forex-backtest-run";
import { computeForexCalendar } from "./internal/forex/forex-calendar";
import { markForexAccount as computeMarkForexAccount } from "./internal/forex/mark-forex-account";
import { priceForexOperation as computePriceForexOperation } from "./internal/forex/price-forex-operation";
import { computeImpliedVolatilityIndex } from "./internal/implied-volatility-index";
import { computeIndicators } from "./internal/indicators-computation";
import { markToMarket as computeMarkToMarket } from "./internal/mark-to-market";
import { priceOperation as computePriceOperation } from "./internal/price-operation";
import { proposeRebalance as computeProposeRebalance } from "./internal/propose-rebalance";
import { proposeSettlement as computeProposeSettlement } from "./internal/propose-settlement";
import { rankCompanies as computeRankCompanies } from "./internal/rank-companies";
import { computeRelativeStrength } from "./internal/relative-strength/relative-strength";
import { runBacktest as computeRunBacktest } from "./internal/run-backtest";
import { score as computeScore } from "./internal/score";

const pricingModelKind = pricingModels[0];

// For the methods that take no market view.
const viewlessProvenance: Pick<
  Provenance,
  "engineVersion" | "pricingModel" | "dataVersion" | "datasetNotes"
> = {
  engineVersion: ENGINE_VERSION,
  pricingModel: pricingModelKind,
  dataVersion: null,
  datasetNotes: [],
};

// Every method that computes an artifact stamps it with the same four fields, read off the
// view it was handed: one place instead of five copies of the same object
// literal.
function provenanceBaseFor(
  view: MarketView,
): Pick<Provenance, "engineVersion" | "pricingModel" | "dataVersion" | "datasetNotes"> {
  return {
    engineVersion: ENGINE_VERSION,
    pricingModel: pricingModelKind,
    dataVersion: view.dataVersion ?? null,
    datasetNotes: view.datasetNotes ?? [],
  };
}

export const engine: Engine = {
  capabilities(): Capabilities {
    return computeCapabilities();
  },

  dataWindow(input: DataWindowInput): DataWindow {
    return computeDataWindow(input);
  },

  forexCalendar(input: ForexCalendarInput): Result<ForexCalendar> {
    return computeForexCalendar(input);
  },

  indicators(input: IndicatorsInput): Promise<Result<IndicatorSeries>> {
    return Promise.resolve(computeIndicators(input));
  },

  priceOperation(input: PriceOperationInput): Promise<Result<OperationPricing>> {
    return Promise.resolve(computePriceOperation(input, provenanceBaseFor(input.view)));
  },

  evaluateStrategy(input: EvaluateStrategyInput): Promise<Result<Evaluation>> {
    return Promise.resolve(computeEvaluateStrategy(input));
  },

  runBacktest(input: RunBacktestInput): Promise<Result<BacktestProgress>> {
    return Promise.resolve(computeRunBacktest(input));
  },

  markToMarket(input: MarkToMarketInput): Promise<Result<PortfolioValuation>> {
    return Promise.resolve(computeMarkToMarket(input, provenanceBaseFor(input.view)));
  },

  proposeSettlement(input: ProposeSettlementInput): Promise<Result<SettlementProposal>> {
    return Promise.resolve(computeProposeSettlement(input, provenanceBaseFor(input.view)));
  },

  score(input: ScoreInput): Promise<Result<Score>> {
    return Promise.resolve(computeScore(input, provenanceBaseFor(input.view)));
  },

  impliedVolatilityIndex(
    input: ImpliedVolatilityIndexInput,
  ): Promise<Result<ImpliedVolatilityIndex>> {
    return Promise.resolve(
      computeImpliedVolatilityIndex(
        input.view,
        input.underlying,
        input.at,
        provenanceBaseFor(input.view),
      ),
    );
  },

  assetReading(input: AssetReadingInput): Promise<Result<AssetReading>> {
    return Promise.resolve(
      computeAssetReading(input.view, input.ticker, input.at, provenanceBaseFor(input.view)),
    );
  },

  chartReadings(input: ChartReadingsInput): Promise<Result<ChartReadings>> {
    return Promise.resolve(computeChartReadings(input, provenanceBaseFor(input.view)));
  },

  chartReadingOutcomes(input: ChartReadingOutcomesInput): Promise<Result<ChartReadingOutcomes>> {
    return Promise.resolve(computeChartReadingOutcomes(input, provenanceBaseFor(input.view)));
  },

  expectedRange(input: ExpectedRangeInput): Promise<Result<ExpectedRange>> {
    return Promise.resolve(
      computeExpectedRange(
        input,
        input.source === "asset" ? provenanceBaseFor(input.view) : viewlessProvenance,
      ),
    );
  },

  relativeStrength(input: RelativeStrengthInput): Promise<Result<RelativeStrength>> {
    return Promise.resolve(computeRelativeStrength(input, provenanceBaseFor(input.view)));
  },

  proposeRebalance(input: ProposeRebalanceInput): Promise<Result<RebalanceProposal>> {
    return Promise.resolve(computeProposeRebalance(input, viewlessProvenance));
  },

  priceForexOperation(input: PriceForexOperationInput): Promise<Result<ForexOperationPricing>> {
    return Promise.resolve(computePriceForexOperation(input, provenanceBaseFor(input.view)));
  },

  markForexAccount(input: MarkForexAccountInput): Promise<Result<ForexAccountValuation>> {
    return Promise.resolve(computeMarkForexAccount(input, provenanceBaseFor(input.view)));
  },

  runForexBacktest(input: RunForexBacktestInput): Promise<Result<ForexBacktestRun>> {
    return Promise.resolve(computeForexBacktestRun(input, provenanceBaseFor(input.view)));
  },

  companyFundamentals(
    input: CompanyFundamentalsInput,
  ): Promise<Result<CompanyFundamentalsReading>> {
    return Promise.resolve(computeCompanyFundamentals(input, provenanceBaseFor(input.view)));
  },

  rankCompanies(input: RankCompaniesInput): Promise<Result<CompanyRanking>> {
    return Promise.resolve(computeRankCompanies(input));
  },

  exchangeRateReading(input: ExchangeRateReadingInput): Promise<Result<ExchangeRateReading>> {
    return Promise.resolve(computeExchangeRateReading(input, viewlessProvenance));
  },

  exchangeRateValuation(input: ExchangeRateValuationInput): Promise<Result<ExchangeRateValuation>> {
    return Promise.resolve(computeExchangeRateValuation(input, viewlessProvenance));
  },

  fillAt(input: FillAtInput): FillAt {
    const price =
      input.slippage && input.assetClass === "option"
        ? slippedOptionPrice(input.reference, input.side, input.costModel.optionSlippageRate)
        : input.reference;
    return {
      price,
      costs: computeFillCosts(input.costModel, price, input.quantity, input.assetClass),
    };
  },
};
