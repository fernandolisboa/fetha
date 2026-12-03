import Decimal from "decimal.js";
import type { Instant, SessionDate } from "@fetha/contracts";
import type { ForexConversionStep, MarketView } from "../../api";
import { baseCurrencyOf, defaultPipSizeOf, quoteCurrencyOf } from "./currency";
import type { ConversionRatio } from "./position-math";
import { forexPriceString, readForexPrice, staleAt, type ForexReading } from "./price-reading";

export type ConversionRouteStep = {
  pair: string;
  inverted: boolean;
  reading: ForexReading | "own";
};

const USD = "USD";

function reciprocalOf(pair: string): string {
  return quoteCurrencyOf(pair) + baseCurrencyOf(pair);
}

// ADR-0083 section 5, in route order, leaving out any pair that repeats a currency and the
// reciprocal of the operation's own pair, which is never consulted.
export function conversionCandidates(ownPair: string, account: string): string[] {
  const quote = quoteCurrencyOf(ownPair);
  if (quote === account) return [];
  const reciprocal = reciprocalOf(ownPair);
  return [
    ...new Set(
      [
        quote + account,
        account + quote,
        quote + USD,
        USD + quote,
        USD + account,
        account + USD,
      ].filter((pair) => baseCurrencyOf(pair) !== quoteCurrencyOf(pair) && pair !== reciprocal),
    ),
  ];
}

export function referencedInstruments(pairs: readonly string[], account: string): string[] {
  return [...new Set(pairs.flatMap((pair) => [pair, ...conversionCandidates(pair, account)]))];
}

// A leg from `from` to `to`: the pair `from+to` direct, else `to+from` inverted. The operation's
// own pair, when it is either candidate, serves the leg at the scenario's price before the other
// candidate is looked at (ADR-0083 section 5).
function leg(
  view: MarketView,
  ownPair: string,
  from: string,
  to: string,
  t: Instant,
): ConversionRouteStep | null {
  const candidates = [
    [from + to, false],
    [to + from, true],
  ] as const;
  const own = candidates.find(([pair]) => pair === ownPair);
  if (own) return { pair: own[0], inverted: own[1], reading: "own" };
  for (const [pair, inverted] of candidates) {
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

export function conversionRatio(
  route: readonly ConversionRouteStep[],
  ownPrice: Decimal,
): ConversionRatio {
  return route.reduce(
    ({ numerator, denominator }, step) => {
      const price = stepPrice(step, ownPrice);
      return step.inverted
        ? { numerator, denominator: denominator.times(price) }
        : { numerator: numerator.times(price), denominator };
    },
    { numerator: new Decimal(1), denominator: new Decimal(1) },
  );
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
