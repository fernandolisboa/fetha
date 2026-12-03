import Decimal from "decimal.js";
import type { DecimalString, Instant, SessionDate } from "@fetha/contracts";
import type { Candle, MarketView, Quote } from "../../api";
import { parseDecimal, toDecimalStringAtLeastScale } from "../decimal";
import { instantMs } from "../instant";
import { codeUnitCompare } from "../order";
import { latestVisibleIndexed, rowsWithKey } from "../view-index";
import { forexSessionClosesAfterSession, forexSessionOfInstant } from "./calendar";

export type ForexReading = {
  price: Decimal;
  source: "mid" | "last" | "close";
  session: SessionDate;
  spread: Decimal | null;
};

const quoteTickerOf = (quote: Quote): string => quote.ticker;
const candleTickerOf = (candle: Candle): string => candle.ticker;
const candleSeriesKeyOf = (candle: Candle): string => `${candle.ticker}|${candle.timeframe}`;

const timeframeRank = (timeframe: string): number => (timeframe === "D1" ? 0 : 1);

function timeframeOrder(a: string, b: string): number {
  return timeframeRank(a) - timeframeRank(b) || codeUnitCompare(a, b);
}

const timeframesByCandles = new WeakMap<readonly Candle[], Map<string, string[]>>();

// The timeframes a pair has candles in, D1 first then in code-unit order: the candle tie-break
// of ADR-0083 section 5, computed once per candles array like the view-index lookups.
function timeframesOf(candles: readonly Candle[], pair: string): readonly string[] {
  let byPair = timeframesByCandles.get(candles);
  if (!byPair) {
    byPair = new Map();
    timeframesByCandles.set(candles, byPair);
  }
  let timeframes = byPair.get(pair);
  if (!timeframes) {
    timeframes = [
      ...new Set(rowsWithKey(candles, candleTickerOf, pair).map((c) => c.timeframe)),
    ].sort(timeframeOrder);
    byPair.set(pair, timeframes);
  }
  return timeframes;
}

function latestCandle(candles: readonly Candle[], pair: string, t: Instant): Candle | null {
  let latest: Candle | null = null;
  for (const timeframe of timeframesOf(candles, pair)) {
    const candle = latestVisibleIndexed(
      rowsWithKey(candles, candleSeriesKeyOf, `${pair}|${timeframe}`),
      t,
    );
    if (candle && (latest === null || instantMs(candle.asOf) > instantMs(latest.asOf))) {
      latest = candle;
    }
  }
  return latest;
}

type Candidate = { reading: ForexReading; asOfMs: number };

function quoteCandidate(view: MarketView, pair: string, t: Instant): Candidate | null {
  const quote = latestVisibleIndexed(rowsWithKey(view.quotes, quoteTickerOf, pair), t);
  if (!quote) return null;
  const asOfMs = instantMs(quote.asOf);
  const session = forexSessionOfInstant(quote.asOf).date;
  if (quote.bid !== null && quote.ask !== null) {
    const bid = parseDecimal(quote.bid);
    const ask = parseDecimal(quote.ask);
    return {
      reading: {
        price: bid.add(ask).div(2),
        source: "mid",
        session,
        spread: ask.gt(bid) ? ask.sub(bid) : null,
      },
      asOfMs,
    };
  }
  if (quote.last !== null) {
    return {
      reading: { price: parseDecimal(quote.last), source: "last", session, spread: null },
      asOfMs,
    };
  }
  return null;
}

// ADR-0083 section 5: the fresher of the pair's latest visible quote (mid, else last, else no
// candidate) and its latest visible candle of any timeframe; the quote wins a tie. A quote whose
// bid equals its ask is a mid written twice and carries no spread (section 6).
export function readForexPrice(view: MarketView, pair: string, t: Instant): ForexReading | null {
  const fromQuote = quoteCandidate(view, pair, t);
  const candle = latestCandle(view.candles, pair, t);
  if (fromQuote && (!candle || fromQuote.asOfMs >= instantMs(candle.asOf))) {
    return fromQuote.reading;
  }
  if (!candle) return null;
  return {
    price: parseDecimal(candle.close),
    source: "close",
    session: candle.session,
    spread: null,
  };
}

// ADR-0083 section 5: stale iff a forex session closed after the reading's own session closed
// and at or before `t`.
export function staleAt(session: SessionDate, t: Instant): { session: SessionDate } | null {
  return forexSessionClosesAfterSession(session, t) ? { session } : null;
}

export function pipetteScaleOf(pipSize: Decimal): number {
  return pipSize.decimalPlaces() + 1;
}

export function forexPriceString(price: Decimal, pipSize: Decimal): DecimalString {
  return toDecimalStringAtLeastScale(price, pipetteScaleOf(pipSize));
}
