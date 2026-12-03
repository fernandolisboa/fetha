import type {
  DecimalString,
  ForexInstrument,
  ForexUnits,
  Instant,
  MinorUnits,
  SessionDate,
  Timeframe,
} from "@fetha/contracts";
import type { Candle, MarketView, Quote } from "../api";
import type { ProvenanceBase } from "../internal/provenance";

export const FOREX_PROVENANCE_BASE: ProvenanceBase = {
  engineVersion: "test",
  pricingModel: "bsm_continuous_yield",
  dataVersion: null,
  datasetNotes: [],
};

export function forexView(rows: { candles?: Candle[]; quotes?: Quote[] } = {}): MarketView {
  return {
    calendar: [],
    candles: rows.candles ?? [],
    corporateActions: [],
    optionSeries: [],
    optionPrices: [],
    quotes: rows.quotes ?? [],
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

export function forexCandle(
  pair: string,
  session: SessionDate,
  asOf: Instant,
  close: string,
  timeframe: Timeframe = "D1",
): Candle {
  const price = close as DecimalString;
  return {
    ticker: pair,
    timeframe,
    session,
    asOf,
    open: price,
    high: price,
    low: price,
    close: price,
    tradedQuantity: 0,
  };
}

export function forexQuote(
  pair: string,
  asOf: Instant,
  prices: { bid?: string; ask?: string; last?: string },
): Quote {
  return {
    ticker: pair,
    asOf,
    bid: (prices.bid ?? null) as DecimalString | null,
    ask: (prices.ask ?? null) as DecimalString | null,
    last: (prices.last ?? null) as DecimalString | null,
  };
}

export function units(value: number): ForexUnits {
  return value as ForexUnits;
}

export function minorUnits(value: number): MinorUnits {
  return value as MinorUnits;
}

export function instrument(
  pair: string,
  rest: Omit<ForexInstrument, "pair"> = {},
): ForexInstrument {
  return { pair, ...rest };
}
