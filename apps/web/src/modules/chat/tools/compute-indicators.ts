import { z } from "zod";
import {
  indicatorSpecSchema,
  instantSchema,
  isWithinIndicatorBounds,
  tickerSchema,
  type DecimalString,
  type IndicatorSpec,
} from "@fetha/contracts";
import { engine } from "@fetha/engine";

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
// Positions from the end: the latest candle, 5 and 20 sessions before it.
const POSITIONS = [-1, -6, -21] as const;
const POSITIONS_SPAN = 21;
// Candles per session of the longest length, plus the span of the positions: enough for every
// indicator here, the slowest to settle being the ADX, to have a value at all three.
const WINDOW_PER_LENGTH = 12;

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
      Math.max(...indicators.map((spec) => spec.length)) * WINDOW_PER_LENGTH + POSITIONS_SPAN,
    );
    const result = await engine.indicators({
      view,
      ticker,
      timeframe: "D1",
      indicators,
      at: instantSchema.parse(now.toISOString()),
      form: "adjusted",
    });
    if (!result.ok) return failed(UNAVAILABLE);
    const { candles, series } = result.value;
    const last = candles.at(-1);
    if (!last) return failed(UNAVAILABLE);

    const computed = indicators.map((spec, index) => {
      const [latest, fiveBefore, twentyBefore] = POSITIONS.map((position) => {
        const candle = candles.at(position);
        return {
          session: candle ? formatSessionDate(candle.session) : null,
          value: valueText(ticker, spec, series[index]?.values.at(position) ?? null),
        };
      });
      return {
        name: indicatorName(spec),
        latest: latest ?? null,
        fiveSessionsBefore: { label: "5 pregões antes", ...fiveBefore },
        twentySessionsBefore: { label: "20 pregões antes", ...twentyBefore },
      };
    });
    return marketFacts(ticker, [{ ticker, session: last.session }], {
      ticker,
      session: formatSessionDate(last.session),
      close: priceText(ticker, last.close),
      indicators: computed,
    });
  },
});
