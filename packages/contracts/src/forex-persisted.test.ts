import { describe, expect, it } from "vitest";
import {
  forexEntrySignalSchema,
  forexOperationPricingSchema,
  forexSimulatedOperationSchema,
} from "./forex-persisted";
import type { DecimalString } from "./scalars";

function decimal(value: string): DecimalString {
  return value as DecimalString;
}

const accountMoney = { currency: "USD" as const, minorUnits: 5000 };

const entrySignal = {
  side: "buy" as const,
  at: "2026-12-02T19:00:00.000Z",
  session: "2026-12-02",
  stop: { kind: "distance" as const, distance: decimal("0.00120") },
  target: { kind: "level" as const, price: decimal("1.09120") },
  indicators: [{ indicator: { kind: "sma" as const, length: 50 }, value: decimal("1.08000") }],
};

const operationPricing = {
  at: "2026-12-02T19:00:00.000Z",
  pair: "EURUSD",
  side: "buy" as const,
  units: 50000,
  lots: decimal("0.5"),
  entry: decimal("1.08512"),
  entrySource: "close" as const,
  stale: null,
  stop: decimal("1.07850"),
  target: decimal("1.09120"),
  pipSize: decimal("0.0001"),
  stopPips: decimal("66.2"),
  targetPips: decimal("60.8"),
  pipValue: accountMoney,
  notional: accountMoney,
  margin: {
    required: accountMoney,
    leverage: decimal("30"),
    rate: decimal("0.0333"),
    source: "leverage" as const,
  },
  spread: { pips: decimal("1"), source: "settings" as const, cost: accountMoney },
  swapPerNight: accountMoney,
  risk: accountMoney,
  reward: accountMoney,
  rewardToRisk: decimal("2.08"),
  sizing: { fraction: decimal("0.02"), capital: accountMoney, limitedBy: "risk" as const },
  conversion: [],
  notes: [{ code: "spread_not_modeled", message: "..." }],
  provenance: {
    engineVersion: "0.21.0",
    pricingModel: "bsm_continuous_yield",
    truncated: [],
    dataVersion: null,
    datasetNotes: [],
  },
};

const simulatedOperation = {
  id: "op-1",
  side: "buy" as const,
  units: 50000,
  lots: decimal("0.5"),
  signalAt: "2026-12-02T19:00:00.000Z",
  openedAt: "2026-12-02T20:00:00.000Z",
  entryReference: decimal("1.08512"),
  entry: decimal("1.08517"),
  stop: decimal("1.07850"),
  target: decimal("1.09120"),
  risk: accountMoney,
  limitedBy: "risk" as const,
  closedAt: "2026-12-03T20:00:00.000Z",
  exitReference: decimal("1.07850"),
  exit: decimal("1.07845"),
  closeReason: "stop" as const,
  pricePnl: accountMoney,
  swap: { nights: 1, amount: accountMoney },
  spread: accountMoney,
  slippage: accountMoney,
  pnl: accountMoney,
};

describe("forexEntrySignalSchema", () => {
  it("round-trips a signal", () => {
    expect(forexEntrySignalSchema.parse(entrySignal)).toEqual(entrySignal);
  });

  it("drops an unrecognised key rather than rejecting the row", () => {
    const withExtra = { ...entrySignal, somethingNew: "x" };
    expect(forexEntrySignalSchema.parse(withExtra)).toEqual(entrySignal);
  });

  it("refuses a malformed signal", () => {
    expect(forexEntrySignalSchema.safeParse({ ...entrySignal, side: "long" }).success).toBe(false);
  });
});

describe("forexOperationPricingSchema", () => {
  it("round-trips the card's pricing", () => {
    expect(forexOperationPricingSchema.parse(operationPricing)).toEqual(operationPricing);
  });

  it("drops an unrecognised key", () => {
    const withExtra = { ...operationPricing, somethingNew: "x" };
    expect(forexOperationPricingSchema.parse(withExtra)).toEqual(operationPricing);
  });

  it("accepts every nullable field as null", () => {
    const nulled = {
      ...operationPricing,
      stale: null,
      stop: null,
      target: null,
      stopPips: null,
      targetPips: null,
      spread: null,
      swapPerNight: null,
      risk: null,
      reward: null,
      rewardToRisk: null,
      sizing: null,
    };
    expect(forexOperationPricingSchema.parse(nulled)).toEqual(nulled);
  });

  it("refuses a malformed pricing", () => {
    expect(forexOperationPricingSchema.safeParse({ ...operationPricing, units: -1 }).success).toBe(
      false,
    );
  });
});

describe("forexSimulatedOperationSchema", () => {
  it("round-trips a simulated operation", () => {
    expect(forexSimulatedOperationSchema.parse(simulatedOperation)).toEqual(simulatedOperation);
  });

  it("drops an unrecognised key", () => {
    const withExtra = { ...simulatedOperation, somethingNew: "x" };
    expect(forexSimulatedOperationSchema.parse(withExtra)).toEqual(simulatedOperation);
  });

  it("accepts a null target and swap", () => {
    const nulled = { ...simulatedOperation, target: null, swap: null };
    expect(forexSimulatedOperationSchema.parse(nulled)).toEqual(nulled);
  });

  it("refuses an unknown closeReason", () => {
    expect(
      forexSimulatedOperationSchema.safeParse({ ...simulatedOperation, closeReason: "margin_call" })
        .success,
    ).toBe(false);
  });
});
