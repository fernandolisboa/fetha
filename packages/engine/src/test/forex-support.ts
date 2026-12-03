import type {
  Condition,
  DecimalString,
  ForexExitRule,
  ForexInstrument,
  ForexSideRules,
  ForexStrategyDefinition,
  ForexUnits,
  Instant,
  MinorUnits,
  SessionDate,
  Timeframe,
} from "@fetha/contracts";
import type { AccountMoney, Candle, ForexBacktestConfig, MarketView, Quote } from "../api";
import type { ProvenanceBase } from "../internal/provenance";
import { decimalString } from "./support";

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

// July 2024 sits inside US daylight saving time (UTC-4), so 17:00 New York is 21:00Z: the session
// dated D opens at 21:00Z on the calendar day before D and closes at 21:00Z on D (ADR-0088
// section 1), Monday's session opening on Sunday.
export const closeOf = (date: string): Instant => `${date}T21:00:00.000Z`;
export const openOf = (date: string): Instant =>
  closeOf(new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10));

export function ohlcCandle(
  date: SessionDate,
  ohlc: string,
  rest: Partial<Pick<Candle, "timeframe" | "asOf">> = {},
): Candle {
  const [open, high, low, close] = ohlc.split(" ").map(decimalString);
  if (!open || !high || !low || !close) throw new Error(`candle: four prices expected: ${ohlc}`);
  return {
    ticker: "EURUSD",
    timeframe: rest.timeframe ?? "D1",
    session: date,
    asOf: rest.asOf ?? closeOf(date),
    open,
    high,
    low,
    close,
    tradedQuantity: 0,
  };
}

export const usd = (minor: number): AccountMoney => ({
  currency: "USD",
  minorUnits: minorUnits(minor),
});

export function closeCompare(comparator: ">" | "<", value: string): Condition {
  return {
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator,
    right: { kind: "constant", value: decimalString(value) },
  };
}
export const closeAbove = (value: string): Condition => closeCompare(">", value);
export const closeBelow = (value: string): Condition => closeCompare("<", value);

export const pipsStop = (pips: string): ForexExitRule => ({
  kind: "stop",
  level: { kind: "pips", pips: decimalString(pips) },
});

export function forexDefinition(sides: {
  long?: ForexSideRules;
  short?: ForexSideRules;
  timeframe?: ForexStrategyDefinition["timeframe"];
}): ForexStrategyDefinition {
  return {
    instrument: "fx_pair",
    name: "test",
    timeframe: sides.timeframe ?? "D1",
    ...(sides.long ? { long: sides.long } : {}),
    ...(sides.short ? { short: sides.short } : {}),
    sizing: { kind: "fixed_risk", fraction: decimalString("0.02") },
  };
}

// Zero spread, zero slippage and no swap rates on EURUSD in a 10,000.00 USD account: the
// frictionless run ADR-0089 section 6 prices with every cost at zero.
export function backtestConfig(
  strategy: ForexStrategyDefinition,
  period: { from: SessionDate; to: SessionDate },
  overrides: Partial<ForexBacktestConfig> = {},
): ForexBacktestConfig {
  return {
    strategy: { id: "fx-test", definition: strategy },
    instrument: { pair: "EURUSD", spreadPips: decimalString("0") },
    account: { currency: "USD" },
    period,
    initialCapital: minorUnits(1_000_000),
    slippagePips: decimalString("0"),
    walkForward: null,
    ...overrides,
  };
}
