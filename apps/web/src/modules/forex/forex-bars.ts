import { Decimal } from "decimal.js";

import { forexCandleSlots } from "./forex-calendar";
import type { ForexBar, ForexHourlyBar, ForexOhlc, ForexTimeframe } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;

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

function mergeHour(into: ForexHourlyBar | null, hour: ForexHourlyBar): ForexHourlyBar {
  if (into === null) return hour;
  return {
    time: into.time,
    mid: merge(into.mid, hour.mid),
    bid: mergeSide(into.bid, hour.bid),
    ask: mergeSide(into.ask, hour.ask),
    volume: into.volume === null || hour.volume === null ? null : into.volume + hour.volume,
  };
}

// Hourly bars, in any order, into bars of `timeframe` aligned to the forex day (the engine's
// own calendar, ADR-0088 section 1). A period is kept only when its own opening and closing
// hours are present, so neither end of the series, nor either side of a gap in it, yields a bar
// with a wrong open or close. A missing hour inside a period (no ticks) is tolerated.
export function barsOf(hourly: readonly ForexHourlyBar[], timeframe: ForexTimeframe): ForexBar[] {
  if (hourly.length === 0) return [];
  const byOpen = new Map(hourly.map((hour) => [Date.parse(hour.time), hour] as const));
  const times = [...byOpen.keys()];
  const slots = forexCandleSlots(
    new Date(Math.min(...times)),
    new Date(Math.max(...times) + HOUR_MS),
    timeframe,
  );

  const bars: ForexBar[] = [];
  for (const slot of slots) {
    const openMs = Date.parse(slot.open);
    const closeMs = Date.parse(slot.close);
    if (!byOpen.has(openMs) || !byOpen.has(closeMs - HOUR_MS)) continue;

    let merged: ForexHourlyBar | null = null;
    for (let hourStart = openMs; hourStart < closeMs; hourStart += HOUR_MS) {
      const hour = byOpen.get(hourStart);
      if (hour) merged = mergeHour(merged, hour);
    }
    if (merged === null) continue;

    bars.push({ ...merged, time: slot.open, session: slot.session, asOf: slot.close });
  }
  return bars;
}
