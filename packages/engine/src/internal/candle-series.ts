import Decimal from "decimal.js";
import type { Instant, Ticker, Timeframe } from "@fetha/contracts";
import type { Candle, CorporateActionFactor, TruncationReport } from "../api";
import { PRICE_SCALE, toDecimalString } from "./decimal";
import { compareInstants, instantMs, isAfter } from "./instant";
import { assertDefined } from "./invariant";
import { codeUnitCompare, sortedEntries, sortUnique } from "./order";

export type BuildCandleSeriesInput = {
  candles: readonly Candle[];
  corporateActions: readonly CorporateActionFactor[];
  ticker: Ticker;
  timeframe: Timeframe;
  at: Instant;
};

export type CandleSeriesResult =
  | {
      ok: true;
      value: {
        nominal: Candle[];
        adjusted: Candle[];
        truncated: TruncationReport[];
        versions: Candle[][];
        firstAsOf: Instant[];
        factors: Decimal[];
      };
    }
  | { ok: false; error: { path: string; message: string } };

export const priceFields = ["open", "high", "low", "close"] as const;

export function positivePriceError(
  candles: readonly Candle[],
  corporateActions: readonly CorporateActionFactor[],
): { path: string; message: string } | null {
  for (const [index, c] of candles.entries()) {
    for (const field of priceFields) {
      if (!isPositiveDecimal(c[field])) {
        return {
          path: `view.candles[${String(index)}].${field}`,
          message: "a candle's open, high, low and close must be strictly positive",
        };
      }
    }
  }
  for (const [index, factor] of corporateActions.entries()) {
    if (!isPositiveDecimal(factor.factor)) {
      return {
        path: `view.corporateActions[${String(index)}].factor`,
        message: "a corporate-action factor must be strictly positive",
      };
    }
  }
  return null;
}

export function buildCandleSeries(input: BuildCandleSeriesInput): CandleSeriesResult {
  const priceError = positivePriceError(input.candles, input.corporateActions);
  if (priceError) return { ok: false, error: priceError };

  const sortedCandles = sortUnique(
    input.candles,
    (c) => `${c.ticker}|${c.timeframe}|${String(instantMs(c.asOf))}`,
    (a, b) =>
      codeUnitCompare(a.ticker, b.ticker) ||
      codeUnitCompare(a.timeframe, b.timeframe) ||
      compareInstants(a.asOf, b.asOf),
  );
  if (!sortedCandles.ok) {
    return {
      ok: false,
      error: {
        path: "view.candles",
        message: `duplicate candle row for ${sortedCandles.duplicateKey}`,
      },
    };
  }

  const sortedFactors = sortUnique(
    input.corporateActions,
    (f) => `${f.ticker}|${f.exDate}`,
    (a, b) =>
      codeUnitCompare(a.ticker, b.ticker) ||
      codeUnitCompare(a.exDate, b.exDate) ||
      compareInstants(a.asOf, b.asOf),
  );
  if (!sortedFactors.ok) {
    return {
      ok: false,
      error: {
        path: "view.corporateActions",
        message: `duplicate corporate action factor for ${sortedFactors.duplicateKey}`,
      },
    };
  }

  const truncated: TruncationReport[] = [];
  const otherTickerCandleDrops = new Map<string, number>();
  const visible: Candle[] = [];
  let afterAtDropped = 0;

  for (const c of sortedCandles.value) {
    if (c.ticker !== input.ticker) {
      otherTickerCandleDrops.set(c.ticker, (otherTickerCandleDrops.get(c.ticker) ?? 0) + 1);
      continue;
    }
    if (c.timeframe !== input.timeframe) continue;
    if (isAfter(c.asOf, input.at)) {
      afterAtDropped += 1;
      continue;
    }
    visible.push(c);
  }
  const { nominal, versions, firstAsOf } = latestVersions(visible, input.timeframe);

  if (afterAtDropped > 0) {
    truncated.push({
      collection: "candles",
      ticker: input.ticker,
      dropped: afterAtDropped,
      reason: "after_at",
    });
  }
  for (const [ticker, dropped] of sortedEntries(otherTickerCandleDrops)) {
    truncated.push({ collection: "candles", ticker, dropped, reason: "unreferenced_instrument" });
  }

  const otherTickerFactorDrops = new Map<string, number>();
  let afterAtFactorsDropped = 0;
  const visibleFactors: CorporateActionFactor[] = [];
  for (const f of sortedFactors.value) {
    if (f.ticker !== input.ticker) {
      otherTickerFactorDrops.set(f.ticker, (otherTickerFactorDrops.get(f.ticker) ?? 0) + 1);
      continue;
    }
    if (isAfter(f.asOf, input.at)) {
      afterAtFactorsDropped += 1;
      continue;
    }
    visibleFactors.push(f);
  }

  if (afterAtFactorsDropped > 0) {
    truncated.push({
      collection: "corporateActions",
      ticker: input.ticker,
      dropped: afterAtFactorsDropped,
      reason: "after_at",
    });
  }
  for (const [ticker, dropped] of sortedEntries(otherTickerFactorDrops)) {
    truncated.push({
      collection: "corporateActions",
      ticker,
      dropped,
      reason: "unreferenced_instrument",
    });
  }

  const factors = nominal.map((c) =>
    visibleFactors.reduce(
      (acc, f) => (f.exDate > c.session ? acc.mul(new Decimal(f.factor)) : acc),
      new Decimal(1),
    ),
  );
  const adjusted = nominal.map((c, i) => {
    const product = assertDefined(factors[i], "candle-series: factor of a nominal candle");
    if (product.equals(1)) return c;
    const adjustedFields = Object.fromEntries(
      priceFields.map((field) => [
        field,
        toDecimalString(new Decimal(c[field]).mul(product), PRICE_SCALE),
      ]),
    );
    return {
      ...c,
      ...adjustedFields,
      tradedQuantity: scaleTradedQuantity(c.tradedQuantity, product),
    };
  });

  return { ok: true, value: { nominal, adjusted, truncated, versions, firstAsOf, factors } };
}

// A daily candle is identified by its session (#38, ADR-0055): a restated row replaces the
// earlier version from its own asOf on, and the session keeps the slot its first version took,
// so the series stays in the order sessions were published. `versions` holds each slot's visible
// versions in asOf order; `firstAsOf` is the first one's instant, the one a catch-up evaluates the
// session at. Intraday candles stay keyed by asOf. `rows` is sorted by asOf, with no two sharing an
// instant (sortUnique), so the last version is the latest.
function latestVersions(
  rows: readonly Candle[],
  timeframe: Timeframe,
): { nominal: Candle[]; versions: Candle[][]; firstAsOf: Instant[] } {
  if (timeframe !== "D1") {
    return {
      nominal: [...rows],
      versions: rows.map((c) => [c]),
      firstAsOf: rows.map((c) => c.asOf),
    };
  }
  const slotBySession = new Map<string, number>();
  const nominal: Candle[] = [];
  const versions: Candle[][] = [];
  const firstAsOf: Instant[] = [];
  for (const c of rows) {
    const slot = slotBySession.get(c.session);
    if (slot === undefined) {
      slotBySession.set(c.session, nominal.length);
      nominal.push(c);
      versions.push([c]);
      firstAsOf.push(c.asOf);
    } else {
      nominal[slot] = c;
      assertDefined(versions[slot], "candle-series: session slot").push(c);
    }
  }
  return { nominal, versions, firstAsOf };
}

export function isPositiveDecimal(value: string): boolean {
  return new Decimal(value).isPositive() && !new Decimal(value).isZero();
}

// UBIQUITOUS_LANGUAGE.md's corporate-action factor applies to "earlier prices and quantities":
// tradedQuantity scales by the inverse of the price factor (a 2-for-1 split doubles the share
// count that traded at half the price). Rounded half up to the nearest integer, ties included,
// so the adjusted series never reports a fractional share count while staying the closest whole
// number to the true pre-split count.
function scaleTradedQuantity(tradedQuantity: number, product: Decimal): number {
  return new Decimal(tradedQuantity)
    .div(product)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toNumber();
}
