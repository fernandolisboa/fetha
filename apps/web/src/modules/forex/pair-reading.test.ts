import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { createReplayForexProvider } from "./e2e-forex-replay";
import { buildForexView } from "./forex-view";
import { forexPairReading, readForexPair, type ForexPairValues } from "./pair-reading";

const d = (value: string) => value as DecimalString;

function values(fields: Partial<ForexPairValues> = {}): ForexPairValues {
  return {
    session: "2026-12-02",
    close: d("1.10000"),
    smaShort: d("1.09000"),
    smaLong: d("1.08000"),
    rsi: d("50"),
    atr: d("0.00650"),
    ...fields,
  };
}

describe("forexPairReading", () => {
  it("reads the trend from close, SMA 50 and SMA 200 in strict order", () => {
    expect(forexPairReading(values(), "EURUSD").trend.label).toBe("up");
    expect(
      forexPairReading(
        values({ close: d("1.07000"), smaShort: d("1.08000"), smaLong: d("1.09000") }),
        "EURUSD",
      ).trend.label,
    ).toBe("down");
    expect(
      forexPairReading(values({ close: d("1.09000"), smaShort: d("1.09000") }), "EURUSD").trend
        .label,
    ).toBe("sideways");
    expect(
      forexPairReading(values({ smaShort: d("1.08000"), smaLong: d("1.08000") }), "EURUSD").trend
        .label,
    ).toBe("sideways");
    expect(forexPairReading(values({ smaLong: null }), "EURUSD").trend.label).toBeNull();
  });

  it("labels RSI at the thresholds' edges: 30 is oversold, 70 overbought", () => {
    const label = (rsi: string) =>
      forexPairReading(values({ rsi: d(rsi) }), "EURUSD").momentum.label;
    expect(label("30")).toBe("oversold");
    expect(label("30.000001")).toBe("neutral");
    expect(label("69.999999")).toBe("neutral");
    expect(label("70")).toBe("overbought");
    expect(forexPairReading(values({ rsi: null }), "EURUSD").momentum.label).toBeNull();
  });

  it("gives ATR in pips, an exact shift by the pip's power of ten", () => {
    expect(forexPairReading(values({ atr: d("0.00142") }), "EURUSD").atrPips).toBe("14.2");
    expect(forexPairReading(values({ atr: d("0.473") }), "USDJPY").atrPips).toBe("47.3");
    expect(forexPairReading(values({ atr: d("0.473") }), "USDJPY", d("0.001")).atrPips).toBe("473");
    expect(forexPairReading(values({ atr: null }), "EURUSD").atrPips).toBeNull();
  });
});

describe("readForexPair", () => {
  it("reads the engine's indicators on the pair's D1 bars at the pipette scale", async () => {
    const replay = await createReplayForexProvider("twelve_data", "a".repeat(32)).hourlyBars(
      "EURUSD",
      { kind: "newest", count: 5000 },
      new Date("2026-12-03T05:30:00Z"),
    );
    if (replay.kind !== "ok") throw new Error("test setup: replay failed");
    const until = new Date("2026-12-02T22:00:00Z");
    const view = buildForexView({
      pair: "EURUSD",
      timeframe: "D1",
      until,
      source: "twelve_data",
      accountCurrency: "USD",
      hourly: new Map([["EURUSD", replay.value]]),
    });

    const reading = await readForexPair(view, { pair: "EURUSD" }, until);

    expect(reading).toEqual({
      session: "2026-12-02",
      close: "1.60876",
      trend: { label: "up", smaShort: "1.60025", smaLong: "1.57505" },
      momentum: { label: "overbought", rsi: "72.141832" },
      atr: "0.00098",
      atrPips: "9.8",
    });
  });

  it("reads nothing from an empty view", async () => {
    const view = buildForexView({
      pair: "EURUSD",
      timeframe: "D1",
      until: new Date("2026-12-02T22:00:00Z"),
      source: "twelve_data",
      accountCurrency: "USD",
      hourly: new Map(),
    });
    expect(await readForexPair(view, { pair: "EURUSD" }, new Date("2026-12-02T22:00:00Z"))).toBe(
      null,
    );
  });
});
