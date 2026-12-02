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
// session (weekend, Dec 25, Jan 1) are dropped. A period is kept only when its own opening and
// closing hours are present, so neither end of the series, nor either side of a gap in it, yields
// a bar with a wrong open or close. A missing hour inside a period (no ticks) is tolerated.
export function barsOf(hourly: readonly ForexHourlyBar[], timeframe: ForexTimeframe): ForexBar[] {
  const hours = periodHours(timeframe);
  const periods: { bar: ForexBar; firstHourOpen: number; lastHourClose: number }[] = [];
  for (const hour of hourly) {
    const hourOpen = new Date(hour.time);
    if (!isForexTradingHour(hourOpen)) continue;
    const openMs = periodOpen(hourOpen, timeframe).getTime();
    const lastHourClose = hourOpen.getTime() + HOUR_MS;
    const current = periods.at(-1);
    if (current?.bar.time === instant(openMs)) {
      const bar = current.bar;
      periods[periods.length - 1] = {
        bar: {
          ...bar,
          mid: merge(bar.mid, hour.mid),
          bid: mergeSide(bar.bid, hour.bid),
          ask: mergeSide(bar.ask, hour.ask),
          volume: bar.volume === null || hour.volume === null ? null : bar.volume + hour.volume,
        },
        firstHourOpen: current.firstHourOpen,
        lastHourClose,
      };
    } else {
      periods.push({
        bar: {
          ...hour,
          time: instant(openMs),
          session: forexSessionOf(new Date(openMs)),
          asOf: instant(openMs + hours * HOUR_MS),
        },
        firstHourOpen: hourOpen.getTime(),
        lastHourClose,
      });
    }
  }
  return periods
    .filter(
      ({ bar, firstHourOpen, lastHourClose }) =>
        firstHourOpen === new Date(bar.time).getTime() &&
        lastHourClose === new Date(bar.asOf).getTime(),
    )
    .map(({ bar }) => bar);
}
