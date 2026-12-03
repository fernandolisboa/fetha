import type {
  AssetReading,
  AssetReadingInput,
  BacktestProgress,
  Capabilities,
  DataWindow,
  DataWindowInput,
  Engine,
  EvaluateStrategyInput,
  Evaluation,
  FillAt,
  FillAtInput,
  ImpliedVolatilityIndex,
  ImpliedVolatilityIndexInput,
  IndicatorSeries,
  IndicatorsInput,
  MarketView,
  MarkToMarketInput,
  OperationPricing,
  PortfolioValuation,
  PriceOperationInput,
  ProposeSettlementInput,
  Provenance,
  Result,
  RunBacktestInput,
  Score,
  ScoreInput,
  SettlementProposal,
} from "./api";
import { ENGINE_VERSION, pricingModels } from "./api";
import { computeAssetReading } from "./internal/asset-reading";
import { capabilities as computeCapabilities } from "./internal/capabilities";
import { dataWindow as computeDataWindow } from "./internal/data-window";
import { evaluateStrategy as computeEvaluateStrategy } from "./internal/evaluate-strategy";
import { fillCosts as computeFillCosts, slippedOptionPrice } from "./internal/fill-pricing";
import { computeImpliedVolatilityIndex } from "./internal/implied-volatility-index";
import { computeIndicators } from "./internal/indicators-computation";
import { markToMarket as computeMarkToMarket } from "./internal/mark-to-market";
import { priceOperation as computePriceOperation } from "./internal/price-operation";
import { proposeSettlement as computeProposeSettlement } from "./internal/propose-settlement";
import { runBacktest as computeRunBacktest } from "./internal/run-backtest";
import { score as computeScore } from "./internal/score";

const pricingModelKind = pricingModels[0];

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
