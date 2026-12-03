import { describe, expect, it } from "vitest";

import { barsOf } from "./forex-bars";
import type { ForexHourlyBar, ForexOhlc } from "./forex-types";

function ohlc(open: string, high: string, low: string, close: string): ForexOhlc {
  return { open, high, low, close } as ForexOhlc;
}

function hour(time: string, prices: ForexOhlc, volume: number | null = 1): ForexHourlyBar {
  return { time: time, mid: prices, bid: null, ask: null, volume };
}

function hours(fromIso: string, count: number): ForexHourlyBar[] {
  const start = new Date(fromIso).getTime();
  return Array.from({ length: count }, (_, i) => {
    const price = (1.1 + i / 10_000).toFixed(4);
    return hour(new Date(start + i * 3_600_000).toISOString(), ohlc(price, price, price, price));
  });
}

describe("barsOf", () => {
  it("dates each hourly bar by its session and closes it an hour later", () => {
    const [bar] = barsOf(hours("2026-12-01T22:00:00Z", 1), "60m");
    expect(bar).toMatchObject({
      time: "2026-12-01T22:00:00.000Z",
      session: "2026-12-02",
      asOf: "2026-12-01T23:00:00.000Z",
    });
  });

  it("rolls the day at 17:00 New York, in winter and in summer", () => {
    expect(
      barsOf(hours("2026-11-30T22:00:00Z", 48), "D1").map((bar) => [
        bar.time,
        bar.session,
        bar.asOf,
      ]),
    ).toEqual([
      ["2026-11-30T22:00:00.000Z", "2026-12-01", "2026-12-01T22:00:00.000Z"],
      ["2026-12-01T22:00:00.000Z", "2026-12-02", "2026-12-02T22:00:00.000Z"],
    ]);
    expect(barsOf(hours("2026-07-06T21:00:00Z", 24), "D1").map((bar) => bar.session)).toEqual([
      "2026-07-07",
    ]);
  });

  it("merges open, high, low, close and volume", () => {
    const bars = [
      hour("2026-12-01T22:00:00.000Z", ohlc("1.1000", "1.1050", "1.0990", "1.1010"), 5),
      hour("2026-12-01T23:00:00.000Z", ohlc("1.1010", "1.1080", "1.1005", "1.1070"), 7),
      hour("2026-12-02T00:00:00.000Z", ohlc("1.1070", "1.1075", "1.0950", "1.0960"), 1),
      hour("2026-12-02T01:00:00.000Z", ohlc("1.0960", "1.0970", "1.0955", "1.0965"), 2),
    ];
    expect(barsOf(bars, "240m")).toEqual([
      {
        time: "2026-12-01T22:00:00.000Z",
        session: "2026-12-02",
        asOf: "2026-12-02T02:00:00.000Z",
        mid: { open: "1.1000", high: "1.108", low: "1.095", close: "1.0965" },
        bid: null,
        ask: null,
        volume: 15,
      },
    ]);
  });

  it("opens 240m bars at 17, 21, 01, 05, 09 and 13 New York", () => {
    expect(
      barsOf(hours("2026-11-30T22:00:00Z", 24), "240m").map((bar) => bar.time.slice(11, 13)),
    ).toEqual(["22", "02", "06", "10", "14", "18"]);
  });

  it("keeps neither a leading nor a trailing partial period", () => {
    expect(barsOf(hours("2026-11-30T22:00:00Z", 30), "D1")).toHaveLength(1);
    expect(barsOf(hours("2026-11-30T23:00:00Z", 47), "D1").map((bar) => bar.session)).toEqual([
      "2026-12-02",
    ]);
    expect(barsOf(hours("2026-11-30T22:00:00Z", 3), "240m")).toEqual([]);
  });

  it("drops a period whose opening or closing hours fall in a gap, keeps one missing an inner hour", () => {
    const series = hours("2026-11-30T22:00:00Z", 72);
    const sessions = (bars: ForexHourlyBar[]) => barsOf(bars, "D1").map((bar) => bar.session);

    expect(sessions(series.filter((_, i) => i < 24 || i >= 32))).toEqual([
      "2026-12-01",
      "2026-12-03",
    ]);
    expect(sessions(series.filter((_, i) => i < 40 || i >= 48))).toEqual([
      "2026-12-01",
      "2026-12-03",
    ]);
    const innerGap = barsOf(
      series.filter((_, i) => i !== 30),
      "D1",
    );
    expect(innerGap.map((bar) => [bar.session, bar.volume])).toEqual([
      ["2026-12-01", 24],
      ["2026-12-02", 23],
      ["2026-12-03", 24],
    ]);
    expect(innerGap[1]?.mid.open).toBe(series[24]?.mid.open);
  });

  it("puts Sunday evening in Monday's session and drops hours the market is closed", () => {
    // 68 hours from Friday 2026-12-04 16:00 EST (21:00 UTC): the 48 from Friday 17:00 to Sunday
    // 17:00 are closed, leaving Friday's last hour and Monday's first 19.
    const bars = barsOf(hours("2026-12-04T21:00:00Z", 68), "60m");
    expect(bars).toHaveLength(20);
    expect(bars[0]?.session).toBe("2026-12-04");
    expect(bars[1]?.time).toBe("2026-12-06T22:00:00.000Z");
    expect(bars[1]?.session).toBe("2026-12-07");
  });

  it("dates bars across the March DST switch by New York's own 17:00", () => {
    const bars = barsOf(hours("2026-03-05T22:00:00Z", 96), "D1");
    expect(bars.map((bar) => [bar.time, bar.session, bar.asOf])).toEqual([
      ["2026-03-05T22:00:00.000Z", "2026-03-06", "2026-03-06T22:00:00.000Z"],
      ["2026-03-08T21:00:00.000Z", "2026-03-09", "2026-03-09T21:00:00.000Z"],
    ]);
  });

  it("gives the same bars whatever order the hours arrive in", () => {
    const series = hours("2026-11-30T22:00:00Z", 48);
    expect(barsOf([...series].reverse(), "240m")).toEqual(barsOf(series, "240m"));
  });

  it("aggregates a multi-year hourly series without overflowing the call stack", () => {
    const bars = barsOf(hours("2014-01-05T22:00:00Z", 200_000), "D1");
    expect(bars.length).toBeGreaterThan(5_000);
  });

  it("keeps bid and ask only when every hour of the period has them", () => {
    const side = ohlc("1.1", "1.2", "1.05", "1.1");
    const both = hours("2026-12-01T22:00:00Z", 4).map((bar) => ({ ...bar, bid: side, ask: side }));
    expect(barsOf(both, "240m")[0]?.bid).toEqual(side);
    const gap = both.map((bar, i) => (i === 2 ? { ...bar, ask: null } : bar));
    expect(barsOf(gap, "240m")[0]?.ask).toBeNull();
  });
});
