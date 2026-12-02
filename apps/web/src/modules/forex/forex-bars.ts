import { Decimal } from "decimal.js";
import type { Instant } from "@fetha/contracts";

import { forexSessionOf, isForexTradingHour, periodHours, periodOpen } from "./forex-calendar";
import type { ForexBar, ForexHourlyBar, ForexOhlc, ForexTimeframe } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;

function instant(ms: number): Instant {
  return new Date(ms).toISOString();
}

function merge(first: ForexOhlc, next: ForexOhlc): ForexOhlc {
  return {
    open: first.open,
    high: Decimal.max(first.high, next.high).toString() as ForexOhlc["high"],
    low: Decimal.min(first.low, next.low).toString() as ForexOhlc["low"],
    close: next.close,
  };
}

function mergeSide(first: ForexOhlc | null, next: ForexOhlc | null): ForexOhlc | null {
  return first === null || next === null ? null : merge(first, next);
}

// Hourly bars, oldest first, into bars of `timeframe` aligned to the forex day. Hours outside a
// session (weekend, Dec 25, Jan 1) are dropped. A period is kept only when the hourly data covers
// it from its open to its close, so neither end of the series is a partial bar.
export function barsOf(hourly: readonly ForexHourlyBar[], timeframe: ForexTimeframe): ForexBar[] {
  const hours = periodHours(timeframe);
  const trading = hourly.filter((bar) => isForexTradingHour(new Date(bar.time)));
  const first = trading[0];
  const last = trading.at(-1);
  if (first === undefined || last === undefined) return [];
  const dataStart = new Date(first.time).getTime();
  const dataEnd = new Date(last.time).getTime() + HOUR_MS;

  const bars: ForexBar[] = [];
  for (const hour of trading) {
    const openMs = periodOpen(new Date(hour.time), timeframe).getTime();
    const open = instant(openMs);
    const current = bars.at(-1);
    if (current?.time === open) {
      bars[bars.length - 1] = {
        ...current,
        mid: merge(current.mid, hour.mid),
        bid: mergeSide(current.bid, hour.bid),
        ask: mergeSide(current.ask, hour.ask),
        volume:
          current.volume === null || hour.volume === null ? null : current.volume + hour.volume,
      };
    } else {
      bars.push({
        ...hour,
        time: open,
        session: forexSessionOf(new Date(openMs)),
        asOf: instant(openMs + hours * HOUR_MS),
      });
    }
  }
  return bars.filter(
    (bar) => new Date(bar.time).getTime() >= dataStart && new Date(bar.asOf).getTime() <= dataEnd,
  );
}
