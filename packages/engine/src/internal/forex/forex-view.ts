import type { DecimalString, Instant, Timeframe } from "@fetha/contracts";
import type { Candle, EngineError, MarketView, Quote, TradingSession } from "../../api";
import { invalidInput } from "../errors";
import { instantMs, isAfter } from "../instant";
import { codeUnitCompare, sortUnique } from "../order";
import { forexSessionForDate } from "./calendar";
import { instantError, parseDecimalInput } from "./forex-input";

const MINUTE_MS = 60_000;
const FIRST_FOREX_SESSION = "1987-01-01";
const LAST_FOREX_SESSION = "2099-12-31";

const INTRADAY_MINUTES = new Map<string, number>(
  Object.entries({ "15m": 15, "30m": 30, "60m": 60, "240m": 240 } satisfies Record<
    Exclude<Timeframe, "D1">,
    number
  >),
);

// The earliest instant a candle of `timeframe` in `session` can close: the session's own close
// for a daily candle, its open plus the candle's length for an intraday one; null for a
// timeframe the engine has no length for.
function earliestCloseMs(timeframe: string, session: TradingSession): number | null {
  if (timeframe === "D1") return instantMs(session.close);
  const minutes = INTRADAY_MINUTES.get(timeframe);
  return minutes === undefined ? null : instantMs(session.open) + minutes * MINUTE_MS;
}

// ADR-0088 section 1: the engine holds a forex candle to the rule instead of trusting its stamp,
// so an early-stamped close is never read before its session ends.
function candleRuleError(candle: Candle, path: string): EngineError | null {
  const session =
    candle.session >= FIRST_FOREX_SESSION && candle.session <= LAST_FOREX_SESSION
      ? forexSessionForDate(candle.session)
      : null;
  if (!session) {
    return invalidInput(`${path}.session`, `not a forex session: ${candle.session}`);
  }
  const earliest = earliestCloseMs(candle.timeframe, session);
  if (earliest === null) {
    return invalidInput(
      `${path}.timeframe`,
      `not a timeframe with a known length: ${candle.timeframe}`,
    );
  }
  if (instantMs(candle.asOf) < earliest) {
    return invalidInput(`${path}.asOf`, "a forex candle cannot close before its slot ends");
  }
  return null;
}

// A row stamped at a parseable instant after `at` is a future row and stays unread (I1); an
// unparseable stamp is not, so it is held to the instant check like any visible row.
function isFutureRow(asOf: Instant, at: Instant): boolean {
  return !Number.isNaN(instantMs(asOf)) && isAfter(asOf, at);
}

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

// ADR-0088 sections 1 and 5: a repeated candle `(ticker, timeframe, asOf)` or quote
// `(ticker, asOf)` would let array order pick the reading (I3); every visible candle of a
// referenced pair keeps to the session rule, every visible row of one is stamped at a canonical
// instant inside the rule's range, and every visible price is strictly positive. `view.calendar` is never read: forex sessions come from the rule.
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
    if (!referenced.has(candle.ticker) || isFutureRow(candle.asOf, at)) continue;
    const path = `view.candles[${String(index)}]`;
    const error =
      instantError(candle.asOf, `${path}.asOf`) ??
      candleRuleError(candle, path) ??
      candlePriceError(candle, path);
    if (error) return error;
  }
  for (const [index, quote] of view.quotes.entries()) {
    if (!referenced.has(quote.ticker) || isFutureRow(quote.asOf, at)) continue;
    const path = `view.quotes[${String(index)}]`;
    const error = instantError(quote.asOf, `${path}.asOf`) ?? quotePriceError(quote, path);
    if (error) return error;
  }
  return null;
}
