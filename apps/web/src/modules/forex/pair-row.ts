import { Decimal } from "decimal.js";
import type { DecimalString, Instant } from "@fetha/contracts";

import { barsOf } from "./forex-bars";
import type { ForexHourlyBar } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;

export interface ForexPairQuote {
  close: DecimalString;
  asOf: Instant;
  previousClose: DecimalString | null;
  change: DecimalString | null;
}

// The newest cached hour against the last whole D1 bar that closed before it. The change is a
// display ratio, as the watchlist's sparkline prints one (docs/adr/0090 section 16).
export function forexPairQuote(hourly: readonly ForexHourlyBar[]): ForexPairQuote | null {
  let latest: ForexHourlyBar | undefined;
  for (const bar of hourly) {
    if (latest === undefined || Date.parse(bar.time) > Date.parse(latest.time)) latest = bar;
  }
  if (latest === undefined) return null;
  const closedAt = Date.parse(latest.time) + HOUR_MS;
  const previous = barsOf(hourly, "D1")
    .filter((bar) => Date.parse(bar.asOf) < closedAt)
    .at(-1);
  const previousClose = previous?.mid.close ?? null;
  return {
    close: latest.mid.close,
    asOf: new Date(closedAt).toISOString(),
    previousClose,
    change:
      previousClose === null
        ? null
        : (new Decimal(latest.mid.close).div(previousClose).minus(1).toFixed() as DecimalString),
  };
}
