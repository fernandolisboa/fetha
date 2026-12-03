import type { DecimalString, Instant } from "@fetha/contracts";
import type { Candle, EngineError, MarketView, Quote } from "../../api";
import { invalidInput } from "../errors";
import { isAtOrBefore } from "../instant";
import { codeUnitCompare, sortUnique } from "../order";
import { parseDecimalInput } from "./forex-input";

function duplicateError<T>(
  rows: readonly T[],
  key: (row: T) => string,
  path: string,
  what: string,
): EngineError | null {
  const result = sortUnique(rows, key, (a, b) => codeUnitCompare(key(a), key(b)));
  return result.ok ? null : invalidInput(path, `duplicate ${what} for ${result.duplicateKey}`);
}

function nonPositive(value: DecimalString): boolean {
  return !parseDecimalInput(value)?.gt(0);
}

function candlePriceError(candle: Candle, path: string): EngineError | null {
  for (const field of ["open", "high", "low", "close"] as const) {
    if (nonPositive(candle[field])) {
      return invalidInput(`${path}.${field}`, "a forex price must be strictly positive");
    }
  }
  return null;
}

function quotePriceError(quote: Quote, path: string): EngineError | null {
  for (const field of ["last", "bid", "ask"] as const) {
    const value = quote[field];
    if (value !== null && nonPositive(value)) {
      return invalidInput(`${path}.${field}`, "a forex price must be strictly positive");
    }
  }
  if (quote.bid !== null && quote.ask !== null && parseDecimalInput(quote.ask)?.lt(quote.bid)) {
    return invalidInput(`${path}.ask`, "an ask below the bid is a negative spread");
  }
  return null;
}

// ADR-0083 section 5: a repeated candle `(ticker, timeframe, asOf)` or quote `(ticker, asOf)`
// would let array order pick the reading (I3), and every visible price of a referenced pair must
// be strictly positive. `view.calendar` is never read: forex sessions come from the rule.
export function forexViewError(
  view: MarketView,
  referenced: ReadonlySet<string>,
  at: Instant,
): EngineError | null {
  const candleDuplicate = duplicateError(
    view.candles,
    (c) => `${c.ticker}|${c.timeframe}|${c.asOf}`,
    "view.candles",
    "candle",
  );
  if (candleDuplicate) return candleDuplicate;
  const quoteDuplicate = duplicateError(
    view.quotes,
    (q) => `${q.ticker}|${q.asOf}`,
    "view.quotes",
    "quote",
  );
  if (quoteDuplicate) return quoteDuplicate;

  for (const [index, candle] of view.candles.entries()) {
    if (!referenced.has(candle.ticker) || !isAtOrBefore(candle.asOf, at)) continue;
    const error = candlePriceError(candle, `view.candles[${String(index)}]`);
    if (error) return error;
  }
  for (const [index, quote] of view.quotes.entries()) {
    if (!referenced.has(quote.ticker) || !isAtOrBefore(quote.asOf, at)) continue;
    const error = quotePriceError(quote, `view.quotes[${String(index)}]`);
    if (error) return error;
  }
  return null;
}
