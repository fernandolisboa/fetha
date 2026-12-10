import Decimal from "decimal.js";
import { ENGINE_VERSION } from "../api";
import type {
  EngineError,
  IndicatorSeries,
  IndicatorsInput,
  Result,
  TruncationReport,
} from "../api";
import type { DecimalString, ForexInstrument, IndicatorSpec } from "@fetha/contracts";
import { alignByInstant } from "./align-by-instant";
import { buildCandleSeries } from "./candle-series";
import { forexViewError } from "./forex/forex-view";
import { forexTimeframes } from "./forex/forex-calendar";
import { instrumentError } from "./forex/forex-input";
import { pipetteScaleOf } from "./forex/price-reading";
import { pipSizeOf } from "./forex/shared";
import { PRICE_SCALE, RATIO_SCALE, parseDecimal, toDecimalString } from "./decimal";
import { adx } from "./indicators/adx";
import { atr, type PriceBar } from "./indicators/atr";
import { bollingerLower, bollingerUpper } from "./indicators/bollinger";
import { donchianHigh, donchianLow } from "./indicators/donchian";
import { ema } from "./indicators/ema";
import { ivRank } from "./indicators/iv-rank";
import { lastRsi, rsi } from "./indicators/rsi";
import { sma } from "./indicators/sma";
import { buildIvIndexSeries } from "./iv-index-series";

export function computeIndicators(input: IndicatorsInput): Result<IndicatorSeries> {
  const form = input.form ?? "adjusted";

  for (const [index, indicator] of input.indicators.entries()) {
    const invalid = validateIndicatorSpec(indicator, index);
    if (invalid) return invalid;
  }

  const priceScale = input.instrument ? forexPriceScale(input, input.instrument) : PRICE_SCALE;
  if (typeof priceScale !== "number") return priceScale;

  const candleSeries = buildCandleSeries({
    candles: input.view.candles,
    corporateActions: input.view.corporateActions,
    ticker: input.ticker,
    timeframe: input.timeframe,
    at: input.at,
  });
  if (!candleSeries.ok) {
    return invalidInput(candleSeries.error.path, candleSeries.error.message);
  }

  const closes = candleSeries.value.adjusted.map((c) => parseDecimal(c.close));
  // A restated daily candle keeps its session's slot but carries a later asOf (ADR-0055), so the
  // slots are aligned by when each session was first published, which is in order.
  const slotAsOf = candleSeries.value.firstAsOf;
  const bars = candleSeries.value.adjusted.map((c) => ({
    high: parseDecimal(c.high),
    low: parseDecimal(c.low),
    close: parseDecimal(c.close),
  }));

  const truncated: TruncationReport[] = [...candleSeries.value.truncated];
  let ivPointAsOf: typeof slotAsOf = [];
  let ivPointValues: Decimal[] = [];

  if (input.indicators.some((spec) => spec.kind === "iv_rank")) {
    const ivSeries = buildIvIndexSeries({
      points: input.view.impliedVolatilityIndex,
      underlying: input.ticker,
      at: input.at,
    });
    if (!ivSeries.ok) {
      return invalidInput(ivSeries.error.path, ivSeries.error.message);
    }
    truncated.push(...ivSeries.value.truncated);
    ivPointAsOf = ivSeries.value.points.map((p) => p.asOf);
    ivPointValues = ivSeries.value.points.map((p) => parseDecimal(p.impliedVolatility));
  }

  const series = input.indicators.map((indicator) => {
    switch (indicator.kind) {
      case "sma":
        return { indicator, values: toDecimalStrings(sma(closes, indicator.length), priceScale) };
      case "donchian_high":
        return {
          indicator,
          values: toDecimalStrings(donchianHigh(bars, indicator.length), priceScale),
        };
      case "donchian_low":
        return {
          indicator,
          values: toDecimalStrings(donchianLow(bars, indicator.length), priceScale),
        };
      case "bollinger_upper":
        return {
          indicator,
          values: toDecimalStrings(
            bollingerUpper(closes, indicator.length, parseDecimal(indicator.deviations)),
            priceScale,
          ),
        };
      case "bollinger_lower":
        return {
          indicator,
          values: toDecimalStrings(
            bollingerLower(closes, indicator.length, parseDecimal(indicator.deviations)),
            priceScale,
          ),
        };
      case "ema":
      case "rsi":
      case "atr":
      case "adx": {
        const { values, scale } = recursiveSeries(
          indicator.kind,
          indicator.length,
          bars,
          priceScale,
        );
        return { indicator, values: toDecimalStrings(values, scale) };
      }
      case "iv_rank": {
        const rankSeries = ivRank(ivPointValues, indicator.lookbackSessions);
        const aligned = alignByInstant(slotAsOf, ivPointAsOf, rankSeries);
        return {
          indicator,
          values: aligned.map((v) => (v ? toDecimalString(v, RATIO_SCALE) : null)),
        };
      }
    }
  });

  return {
    ok: true,
    value: {
      ticker: input.ticker,
      timeframe: input.timeframe,
      form,
      candles: form === "adjusted" ? candleSeries.value.adjusted : candleSeries.value.nominal,
      series,
      notes: [],
      provenance: {
        engineVersion: ENGINE_VERSION,
        pricingModel: "bsm_continuous_yield",
        truncated,
        dataVersion: input.view.dataVersion ?? null,
        datasetNotes: input.view.datasetNotes ?? [],
      },
    },
  };
}

type RecursiveKind = "ema" | "rsi" | "atr" | "adx";

function recursiveSeries(
  kind: RecursiveKind,
  length: number,
  bars: readonly PriceBar[],
  priceScale: number = PRICE_SCALE,
): { values: (Decimal | null)[]; scale: number } {
  switch (kind) {
    case "ema":
      return {
        values: ema(
          bars.map((b) => b.close),
          length,
        ),
        scale: priceScale,
      };
    case "rsi":
      return {
        values: rsi(
          bars.map((b) => b.close),
          length,
        ),
        scale: RATIO_SCALE,
      };
    case "atr":
      return { values: atr(bars, length), scale: priceScale };
    case "adx":
      return { values: adx(bars, length), scale: RATIO_SCALE };
  }
}

// The reading of a recursive indicator at the last bar of `bars`, computed over those bars only:
// the caller passes the fixed trailing window, so the seed never depends on how much history
// precedes it (#239). `priceScale` defaults to B3's `PRICE_SCALE`; a forex caller passes the
// pair's pipette scale instead (ADR-0089 section 2), ignored for `rsi` and `adx`, which stay at
// `RATIO_SCALE` either way.
export function lastRecursiveValue(
  kind: RecursiveKind,
  length: number,
  bars: readonly PriceBar[],
  priceScale: number = PRICE_SCALE,
): DecimalString | null {
  if (kind === "rsi") {
    const last = lastRsi(
      bars.map((b) => b.close),
      length,
    );
    return last ? toDecimalString(last, RATIO_SCALE) : null;
  }
  const { values, scale } = recursiveSeries(kind, length, bars, priceScale);
  const last = values.at(-1);
  return last ? toDecimalString(last, scale) : null;
}

function forexPriceScale(
  input: IndicatorsInput,
  instrument: ForexInstrument,
): number | { ok: false; error: EngineError } {
  const invalid = instrumentError(instrument, "instrument");
  if (invalid) return { ok: false, error: invalid };
  if (instrument.pair !== input.ticker) {
    return invalidInput(
      "instrument.pair",
      `the instrument's pair must be the ticker ${input.ticker}`,
    );
  }
  if (!(forexTimeframes as readonly string[]).includes(input.timeframe)) {
    return invalidInput("timeframe", `not a valid forex timeframe: ${input.timeframe}`);
  }
  const corporateActionIndex = input.view.corporateActions.findIndex(
    (action) => action.ticker === instrument.pair,
  );
  if (corporateActionIndex >= 0) {
    return invalidInput(
      `view.corporateActions[${String(corporateActionIndex)}]`,
      "a forex pair has no corporate actions",
    );
  }
  for (const [index, indicator] of input.indicators.entries()) {
    if (indicator.kind === "iv_rank") {
      return invalidInput(
        `indicators[${String(index)}].kind`,
        "a forex pair has no implied-volatility index",
      );
    }
  }
  const viewError = forexViewError(input.view, new Set([instrument.pair]), input.at);
  if (viewError) return { ok: false, error: viewError };
  return pipetteScaleOf(pipSizeOf(instrument));
}

function toDecimalStrings(values: (Decimal | null)[], scale: number) {
  return values.map((v) => (v ? toDecimalString(v, scale) : null));
}

function invalidInput(path: string, message: string): { ok: false; error: EngineError } {
  return { ok: false, error: { code: "invalid_input", path, message } };
}

function validateIndicatorSpec(
  indicator: IndicatorSpec,
  index: number,
): { ok: false; error: EngineError } | null {
  const path = `indicators[${String(index)}]`;
  if (indicator.kind === "iv_rank") {
    return indicator.lookbackSessions >= 2
      ? null
      : invalidInput(`${path}.lookbackSessions`, "lookbackSessions must be at least 2");
  }
  if (indicator.kind === "bollinger_upper" || indicator.kind === "bollinger_lower") {
    if (indicator.length < 2) return invalidInput(`${path}.length`, "length must be at least 2");
    return parseDecimal(indicator.deviations).gt(0)
      ? null
      : invalidInput(`${path}.deviations`, "deviations must be positive");
  }
  return indicator.length >= 1 ? null : invalidInput(`${path}.length`, "length must be at least 1");
}
