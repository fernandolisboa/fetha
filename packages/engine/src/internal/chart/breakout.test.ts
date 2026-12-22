import { describe, expect, it } from "vitest";
import { chartBar } from "../../test/chart-fixture";
import { donchianHigh, donchianLow } from "../indicators/donchian";
import type { ChartBar } from "./chart-series";
import { breakoutAt } from "./breakout";

const channel = (): (ChartBar | undefined)[] =>
  Array.from({ length: 20 }, (_, i) =>
    chartBar({ high: i === 3 ? 12 : 11, low: i === 7 ? 8 : 9, close: 10, quantity: 100 }),
  );

const read = (close: number, quantity = 100, bars = channel()) =>
  breakoutAt(
    [...bars, chartBar({ high: Math.max(close, 13), low: Math.min(close, 7), close, quantity })],
    bars.length,
  );

describe("breakoutAt", () => {
  it("reads a close past the highest high or the lowest low of the 20 sessions before it", () => {
    expect(read(12.01)).toMatchObject({ direction: "up" });
    expect(read(12.01)?.level.toNumber()).toBe(12);
    expect(read(7.99)).toMatchObject({ direction: "down" });
    expect(read(7.99)?.level.toNumber()).toBe(8);
  });

  it("does not read a close at the extreme, nor a session that only traded past it", () => {
    expect(read(12)).toBeNull();
    expect(read(8)).toBeNull();
    expect(read(10)).toBeNull();
  });

  it("stands on the same channel as the donchian_high and donchian_low indicators", () => {
    const bars = [...channel(), chartBar({ high: 30, low: 1, close: 20 })].flatMap((b) => b ?? []);
    expect(donchianHigh(bars, 20)[20]?.toNumber()).toBe(12);
    expect(donchianLow(bars, 20)[20]?.toNumber()).toBe(8);
  });

  it("ignores an extreme that left the channel 21 sessions ago", () => {
    const bars = [chartBar({ high: 50, low: 1, close: 10 }), ...channel()];
    expect(read(12.01, 100, bars)?.level.toNumber()).toBe(12);
    expect(read(7.99, 100, bars)?.level.toNumber()).toBe(8);
  });

  it("reports the session's quantity over the average of the 20 before it", () => {
    expect(read(12.01, 250)?.volumeRatio?.toNumber()).toBe(2.5);
    const untraded = channel().map((b) => b && { ...b, quantity: b.quantity.mul(0) });
    expect(read(12.01, 250, untraded)?.volumeRatio).toBeNull();
  });

  it("is null when any session of the channel, or the one read, has no candle", () => {
    const gap = channel();
    gap[5] = undefined;
    expect(read(12.01, 100, gap)).toBeNull();
    expect(read(12.01, 100, channel().slice(1))).toBeNull();
    expect(breakoutAt([...channel(), undefined], 20)).toBeNull();
  });
});
