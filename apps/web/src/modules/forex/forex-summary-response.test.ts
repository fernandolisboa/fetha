import { forexBacktestSummarySchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { forexSummaryResponseSchema } from "./forex-summary-response";

const summary = forexBacktestSummarySchema.parse({
  period: { from: "2025-01-12", to: "2026-12-02" },
  dataThrough: "2026-12-02T22:00:00.000Z",
  config: {
    capitalMinor: 1_000_000,
    currency: "USD",
    fraction: "0.02",
    spreadPips: "1",
    slippagePips: "0.5",
    swapRatesGiven: true,
  },
  metrics: {
    sessions: 480,
    operations: 12,
    totalReturn: "0.1065",
    cagr: "0.1065",
    maxDrawdown: "0.0821",
    sharpe: "1.34",
    winRate: "0.4167",
    profitFactor: "1.8",
    exposure: "0.6",
    stopOuts: 2,
    spread: { currency: "USD", minorUnits: 1200 },
    slippage: { currency: "USD", minorUnits: 300 },
    swap: { currency: "USD", minorUnits: -450 },
  },
  walkForward: [],
  operations: 12,
  missedEntries: 1,
  notes: [],
});

describe("forexSummaryResponseSchema", () => {
  it("parses the route's own 200 body", () => {
    const parsed = forexSummaryResponseSchema.safeParse({
      status: "ok",
      recomputed: true,
      strategyId: "fx-trend-sma-50-200",
      pair: "EURUSD",
      source: "twelve_data",
      engineVersion: "0.21.0",
      computedAt: "2026-12-02T22:05:00.000Z",
      summary,
    });
    expect(parsed.success).toBe(true);
  });

  it("refuses an unknown strategy id, never trusting the server blindly", () => {
    const parsed = forexSummaryResponseSchema.safeParse({
      status: "ok",
      recomputed: true,
      strategyId: "not-a-catalog-id",
      pair: "EURUSD",
      source: "twelve_data",
      engineVersion: "0.21.0",
      computedAt: "2026-12-02T22:05:00.000Z",
      summary,
    });
    expect(parsed.success).toBe(false);
  });
});
