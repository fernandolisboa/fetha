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

// Mirrors by value the engine's `resolveSeries` (packages/engine/src/internal/resolve-series.ts,
// outside its public interface): the latest row visible at `at`, and between two rows of the same
// instant the lower strike, then the earlier expiry, then the right.
function supersedes(row: Series, current: Series): boolean {
  if (row.asOf !== current.asOf) return !isAtOrBefore(row.asOf, current.asOf);
  const byStrike = new Decimal(row.strike).cmp(current.strike);
  if (byStrike !== 0) return byStrike < 0;
  if (row.expiry !== current.expiry) return row.expiry < current.expiry;
  return row.right < current.right;
}

// The series behind each option leg's ticker as the view lists it at `at`, which is the strike in
// force: B3 lowers strikes on each distribution.
export function seriesFactsOf(
  legs: readonly { leg: { role: string; ticker: Ticker } }[],
  optionSeries: readonly Series[],
  at: Instant,
): Map<string, OptionSeriesFacts> {
  const facts = new Map<string, OptionSeriesFacts>();
  for (const { leg } of legs) {
    if (leg.role === "stock" || facts.has(leg.ticker)) continue;
    let latest: Series | null = null;
    for (const row of optionSeries) {
      if (row.ticker !== leg.ticker || !isAtOrBefore(row.asOf, at)) continue;
      if (!latest || supersedes(row, latest)) latest = row;
    }
    if (latest) {
      facts.set(leg.ticker, {
        underlying: latest.underlying,
        right: latest.right,
        strike: latest.strike,
        expiry: latest.expiry,
      });
    }
  }
  return facts;
}
