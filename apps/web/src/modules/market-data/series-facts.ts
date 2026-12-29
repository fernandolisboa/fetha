import { Decimal } from "decimal.js";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import type { MarketView, OptionRight } from "@fetha/engine";

import { isAtOrBefore } from "@/lib/instant";

export interface OptionSeriesFacts {
  underlying: Ticker;
  right: OptionRight;
  strike: DecimalString;
  expiry: SessionDate;
}

type Series = MarketView["optionSeries"][number];

interface TieKey {
  strike: string;
  expiry: string;
  right: string;
  ticker: string;
}

// Mirrors by value the engine's `isEarlierOnExactTie`
// (packages/engine/src/internal/resolve-series.ts, outside its public interface; ADR-0013's #21
// addendum): between two rows of one instant, the lower strike, then the earlier expiry, then the
// right wins, so every reader of the chain names the series the engine prices.
export function isEarlierOnExactTie(a: TieKey, b: TieKey): boolean {
  const byStrike = new Decimal(a.strike).cmp(b.strike);
  if (byStrike !== 0) return byStrike < 0;
  if (a.expiry !== b.expiry) return a.expiry < b.expiry;
  if (a.right !== b.right) return a.right < b.right;
  return a.ticker < b.ticker;
}

// The row in force at `at` for each ticker: the latest one visible, which carries the current
// strike (B3 lowers strikes on each distribution).
export function latestSeriesByTicker(
  optionSeries: readonly Series[],
  at: Instant,
): Map<Ticker, Series> {
  const latest = new Map<Ticker, Series>();
  for (const row of optionSeries) {
    if (!isAtOrBefore(row.asOf, at)) continue;
    const current = latest.get(row.ticker);
    const supersedes =
      !current ||
      (row.asOf === current.asOf
        ? isEarlierOnExactTie(row, current)
        : !isAtOrBefore(row.asOf, current.asOf));
    if (supersedes) latest.set(row.ticker, row);
  }
  return latest;
}

export function seriesFactsOf(
  legs: readonly { leg: { role: string; ticker: Ticker } }[],
  optionSeries: readonly Series[],
  at: Instant,
): Map<string, OptionSeriesFacts> {
  const latest = latestSeriesByTicker(optionSeries, at);
  const facts = new Map<string, OptionSeriesFacts>();
  for (const { leg } of legs) {
    const row = leg.role === "stock" ? undefined : latest.get(leg.ticker);
    if (row) {
      facts.set(leg.ticker, {
        underlying: row.underlying,
        right: row.right,
        strike: row.strike,
        expiry: row.expiry,
      });
    }
  }
  return facts;
}
