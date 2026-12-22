import { z } from "zod";
import {
  indicatorSpecSchema,
  instantSchema,
  isWithinIndicatorBounds,
  tickerSchema,
  type DecimalString,
  type IndicatorSpec,
} from "@fetha/contracts";
import { engine, type MarketView } from "@fetha/engine";

import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { isMarketIndex, loadCandleView } from "@/modules/market-data";

import {
  assetCandle,
  defineTool,
  failed,
  marketFacts,
  priceText,
  UNAVAILABLE,
  UNKNOWN_TICKER,
} from "./shared";

const MAX_INDICATORS = 4;
const MAX_LENGTH = 200;
const OFFSETS = [0, 5, 20] as const;
// docs/adr/0048: a recursive indicator is read over the trailing six lengths of candles, so it
// reads the same here as in the asset reading and the signals.
const RECURSIVE_WARM_UP = 6;

const [lengthSpec, bollingerSpec] = indicatorSpecSchema.options;
const priceSpecSchema = z.union([lengthSpec, bollingerSpec]);
type PriceSpec = z.infer<typeof priceSpecSchema>;

// A market index is stored as its close repeated (docs/adr/0062): it has no highs or lows.
const NEEDS_HIGH_LOW: ReadonlySet<IndicatorSpec["kind"]> = new Set([
  "atr",
  "adx",
  "donchian_high",
  "donchian_low",
]);
const NO_HIGH_LOW =
  "A market index has no daily highs and lows, so this indicator cannot be computed for it.";
const INSUFFICIENT = "sem dados suficientes";

function candlesNeeded(spec: PriceSpec): number {
  switch (spec.kind) {
    case "ema":
    case "rsi":
    case "atr":
    case "adx":
      return spec.length * RECURSIVE_WARM_UP;
    case "sma":
    case "donchian_high":
    case "donchian_low":
    case "bollinger_upper":
    case "bollinger_lower":
      return spec.length;
  }
}

function indicatorName(spec: PriceSpec): string {
  const length = `${String(spec.length)} pregões`;
  switch (spec.kind) {
    case "sma":
      return `média móvel simples de ${length}`;
    case "ema":
      return `média móvel exponencial de ${length}`;
    case "rsi":
      return `IFR (RSI) de ${length}`;
    case "atr":
      return `ATR (amplitude média) de ${length}`;
    case "adx":
      return `ADX de ${length}`;
    case "donchian_high":
      return `canal de Donchian, máxima de ${length}`;
    case "donchian_low":
      return `canal de Donchian, mínima de ${length}`;
    case "bollinger_upper":
      return `banda de Bollinger superior de ${length} e ${formatDecimal(spec.deviations)} desvios`;
    case "bollinger_lower":
      return `banda de Bollinger inferior de ${length} e ${formatDecimal(spec.deviations)} desvios`;
  }
}

function valueText(ticker: string, spec: PriceSpec, value: DecimalString | null): string {
  if (value === null) return INSUFFICIENT;
  return spec.kind === "rsi" || spec.kind === "adx"
    ? formatDecimal(value)
    : priceText(ticker, value);
}

async function reading(
  view: MarketView,
  ticker: string,
  spec: PriceSpec,
  offset: number,
  now: Date,
) {
  const end = view.candles.length - offset;
  const window = view.candles.slice(Math.max(0, end - candlesNeeded(spec)), Math.max(0, end));
  const last = window.at(-1);
  if (!last) return { session: null, value: INSUFFICIENT };
  const result = await engine.indicators({
    view: { ...view, candles: window },
    ticker: tickerSchema.parse(ticker),
    timeframe: "D1",
    indicators: [spec],
    at: instantSchema.parse(now.toISOString()),
    form: "adjusted",
  });
  if (!result.ok) return null;
  return {
    session: formatSessionDate(last.session),
    value: valueText(ticker, spec, result.value.series[0]?.values.at(-1) ?? null),
  };
}

export const computeIndicatorsTool = defineTool({
  name: "compute_indicators",
  description:
    `One to ${String(MAX_INDICATORS)} technical indicators of one asset or index from daily ` +
    "closes (sma, ema, rsi, atr, adx, donchian_high, donchian_low, bollinger_upper, " +
    `bollinger_lower), each with a length of at most ${String(MAX_LENGTH)} sessions: the latest ` +
    "value and the values 5 and 20 sessions before. A market index has no highs and lows, so " +
    "atr, adx and donchian are refused for it. Implied volatility rank is in read_asset.",
  schema: z.strictObject({
    ticker: tickerSchema,
    indicators: z.array(priceSpecSchema).min(1).max(MAX_INDICATORS),
  }),
  async execute({ db, now }, { ticker, indicators }) {
    if (indicators.some((spec) => !isWithinIndicatorBounds(spec) || spec.length > MAX_LENGTH)) {
      return failed("An indicator is out of the accepted bounds of this tool.");
    }
    if (isMarketIndex(ticker) && indicators.some((spec) => NEEDS_HIGH_LOW.has(spec.kind))) {
      return failed(NO_HIGH_LOW);
    }
    const candle = await assetCandle(db, ticker);
    if (!candle) return failed(UNKNOWN_TICKER);
    const view = await loadCandleView(
      db,
      ticker,
      Math.max(...indicators.map(candlesNeeded)) + Math.max(...OFFSETS),
    );

    const computed = await Promise.all(
      indicators.map(async (spec) => {
        const [latest, fiveBefore, twentyBefore] = await Promise.all(
          OFFSETS.map((offset) => reading(view, ticker, spec, offset, now)),
        );
        if (!latest || !fiveBefore || !twentyBefore) return null;
        return {
          name: indicatorName(spec),
          latest,
          fiveSessionsBefore: { label: "5 pregões antes", ...fiveBefore },
          twentySessionsBefore: { label: "20 pregões antes", ...twentyBefore },
        };
      }),
    );
    const results = computed.filter((result) => result !== null);
    if (results.length !== indicators.length) return failed(UNAVAILABLE);
    return marketFacts(ticker, {
      ticker,
      session: formatSessionDate(candle.session),
      close: priceText(ticker, candle.close),
      indicators: results,
    });
  },
});
