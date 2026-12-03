import { describe, expect, it } from "vitest";
import { forexTimeframes } from "./forex";
import {
  strategyTimeframeSchema,
  strategyTimeframes,
  timeframeSchema,
  timeframes,
} from "./timeframe";

describe("timeframeSchema", () => {
  it("accepts every timeframe of the closed vocabulary", () => {
    expect(timeframes).toEqual(["15m", "30m", "60m", "240m", "D1"]);
    for (const timeframe of timeframes) {
      expect(timeframeSchema.parse(timeframe)).toBe(timeframe);
    }
  });

  it.each(["1m", "5m", "1h", "W1", "d1", ""])("rejects %s", (value) => {
    expect(timeframeSchema.safeParse(value).success).toBe(false);
  });

  it("holds every forex timeframe", () => {
    for (const timeframe of forexTimeframes) {
      expect(timeframes).toContain(timeframe);
    }
  });
});

describe("strategyTimeframeSchema", () => {
  it("keeps the four timeframes a B3 strategy has always had", () => {
    expect(strategyTimeframes).toEqual(["15m", "30m", "60m", "D1"]);
    for (const timeframe of strategyTimeframes) {
      expect(strategyTimeframeSchema.parse(timeframe)).toBe(timeframe);
    }
  });

  it("refuses 240m", () => {
    expect(strategyTimeframeSchema.safeParse("240m").success).toBe(false);
  });
});
