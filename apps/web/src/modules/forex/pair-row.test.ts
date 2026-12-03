import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";

import { replayHourlyBar } from "./e2e-forex-replay";
import { forexCandleSlots } from "./forex-calendar";
import type { ForexHourlyBar } from "./forex-types";
import { forexPairQuote } from "./pair-row";

function hours(from: string, to: string): ForexHourlyBar[] {
  return forexCandleSlots(new Date(from), new Date(to), "60m")
    .filter((slot) => Date.parse(slot.open) >= Date.parse(from) && slot.close <= to)
    .map((slot) => replayHourlyBar("EURUSD", new Date(slot.open), "twelve_data"));
}

function closeOf(bars: readonly ForexHourlyBar[], open: string): string {
  const bar = bars.find((candidate) => candidate.time === open);
  if (!bar) throw new Error(`no bar at ${open}`);
  return bar.mid.close;
}

describe("forexPairQuote", () => {
  it("is null without a cached bar", () => {
    expect(forexPairQuote([])).toBeNull();
  });

  it("takes the newest hourly close and its close time as the data's age", () => {
    const bars = hours("2026-11-30T22:00:00.000Z", "2026-12-02T14:00:00.000Z");
    const quote = forexPairQuote(bars);
    expect(quote?.close).toBe(closeOf(bars, "2026-12-02T13:00:00.000Z"));
    expect(quote?.asOf).toBe("2026-12-02T14:00:00.000Z");
  });

  it("compares it with the close of the last whole D1 bar before it", () => {
    const bars = hours("2026-11-30T22:00:00.000Z", "2026-12-02T14:00:00.000Z");
    const latest = closeOf(bars, "2026-12-02T13:00:00.000Z");
    const previous = closeOf(bars, "2026-12-01T21:00:00.000Z");
    const quote = forexPairQuote(bars);
    expect(quote?.previousClose).toBe(previous);
    expect(quote?.change).toBe(new Decimal(latest).div(previous).minus(1).toFixed());
  });

  it("uses the D1 bar before when the newest hour closes a D1 bar itself", () => {
    const bars = hours("2026-11-29T22:00:00.000Z", "2026-12-01T22:00:00.000Z");
    const quote = forexPairQuote(bars);
    expect(quote?.asOf).toBe("2026-12-01T22:00:00.000Z");
    expect(quote?.previousClose).toBe(closeOf(bars, "2026-11-30T21:00:00.000Z"));
  });

  it("has no change while no whole D1 bar precedes the newest hour", () => {
    const bars = hours("2026-12-01T23:00:00.000Z", "2026-12-02T05:00:00.000Z");
    const quote = forexPairQuote(bars);
    expect(quote?.previousClose).toBeNull();
    expect(quote?.change).toBeNull();
  });
});
