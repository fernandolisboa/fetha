import Decimal from "decimal.js";
import type { Instant, SessionDate } from "@fetha/contracts";
import type { ForexConversionStep, MarketView } from "../../api";
import { baseCurrencyOf, defaultPipSizeOf, quoteCurrencyOf } from "./currency";
import { forexPriceString, readForexPrice, staleAt, type ForexReading } from "./price-reading";

export type ConversionRouteStep = {
  pair: string;
  inverted: boolean;
  reading: ForexReading | "own";
};

const USD = "USD";

function withoutRepeats(pairs: readonly string[]): string[] {
  return [...new Set(pairs.filter((pair) => baseCurrencyOf(pair) !== quoteCurrencyOf(pair)))];
}

// ADR-0083 section 5, in route order.
export function conversionCandidates(quote: string, account: string): string[] {
  if (quote === account) return [];
  return withoutRepeats([
    quote + account,
    account + quote,
    quote + USD,
    USD + quote,
    USD + account,
    account + USD,
  ]);
}

export function referencedInstruments(pairs: readonly string[], account: string): string[] {
  return [
    ...new Set(
      pairs.flatMap((pair) => [pair, ...conversionCandidates(quoteCurrencyOf(pair), account)]),
    ),
  ];
}

// A leg from `from` to `to`: the pair `from+to` direct, else `to+from` inverted. The operation's
// own pair always has a price, the scenario's (ADR-0083 section 5).
function leg(
  view: MarketView,
  ownPair: string,
  from: string,
  to: string,
  t: Instant,
): ConversionRouteStep | null {
  for (const [pair, inverted] of [
    [from + to, false],
    [to + from, true],
  ] as const) {
    if (pair === ownPair) return { pair, inverted, reading: "own" };
    const reading = readForexPrice(view, pair, t);
    if (reading) return { pair, inverted, reading };
  }
  return null;
}

// The route never changes with freshness: the first candidate with any visible reading is taken.
export function findConversionRoute(
  view: MarketView,
  ownPair: string,
  account: string,
  t: Instant,
): ConversionRouteStep[] | null {
  const quote = quoteCurrencyOf(ownPair);
  if (quote === account) return [];
  const direct = leg(view, ownPair, quote, account, t);
  if (direct) return [direct];
  if (quote === USD || account === USD) return null;
  const toDollar = leg(view, ownPair, quote, USD, t);
  const fromDollar = leg(view, ownPair, USD, account, t);
  return toDollar && fromDollar ? [toDollar, fromDollar] : null;
}

function stepPrice(step: ConversionRouteStep, ownPrice: Decimal): Decimal {
  return step.reading === "own" ? ownPrice : step.reading.price;
}

// Account currency per unit of the quote currency.
export function conversionFactor(
  route: readonly ConversionRouteStep[],
  ownPrice: Decimal,
): Decimal {
  return route.reduce((factor, step) => {
    const price = stepPrice(step, ownPrice);
    return step.inverted ? factor.div(price) : factor.times(price);
  }, new Decimal(1));
}

export function conversionSteps(
  route: readonly ConversionRouteStep[],
  own: { price: Decimal; pipSize: Decimal; stale: { session: SessionDate } | null },
  t: Instant,
): ForexConversionStep[] {
  return route.map((step) =>
    step.reading === "own"
      ? {
          pair: step.pair,
          price: forexPriceString(own.price, own.pipSize),
          inverted: step.inverted,
          stale: own.stale,
        }
      : {
          pair: step.pair,
          price: forexPriceString(step.reading.price, defaultPipSizeOf(step.pair)),
          inverted: step.inverted,
          stale: staleAt(step.reading.session, t),
        },
  );
}
