import { describe, expect, it } from "vitest";
import type { RiskProfile } from "@fetha/contracts";
import type {
  CorporateActionFactor,
  MarketView,
  Operation,
  OptionSeries,
  Position,
  TradingSession,
} from "../api";
import { centavos, dailyCalendar, decimalString, quantity, signedQuantity } from "../test/support";
import { markToMarket } from "./mark-to-market";

const calendar = dailyCalendar(2, 20);
const at = "2024-01-02T21:00:00.000Z";
const provenanceBase = {
  engineVersion: "0.1.0",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

const baseView: MarketView = {
  calendar,
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

function callSeries(ticker: string, strike: string): OptionSeries {
  return {
    ticker,
    underlying: "PETR4",
    right: "call",
    strike: decimalString(strike),
    expiry: "2024-01-21",
    style: "european",
    asOf: at,
  };
}

function stockOperation(overrides: Partial<Operation> = {}): Operation {
  return {
    id: "op-1",
    underlying: "PETR4",
    legs: [
      {
        role: "stock",
        side: "buy",
        ticker: "PETR4",
        quantity: quantity(100),
        entryPrice: decimalString("10.00"),
      },
    ],
    expiry: null,
    openedAt: "2024-01-01",
    strategyVersionId: null,
    rolledFrom: null,
    ...overrides,
  };
}

describe("markToMarket", () => {
  it("marks a stock-only operation's unrealized P&L against its entry price", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [stockOperation()], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(200_00));
    expect(result.value.operations[0]?.pricing.spot).toBe(decimalString("12.00"));
  });

  it("flags a stale mark on an option leg with the session of its last trade, fair value alongside", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
      optionSeries: [callSeries("PETR4C28", "28.00")],
      optionPrices: [
        {
          ticker: "PETR4C28",
          session: "2024-01-01",
          asOf: at,
          average: null,
          close: decimalString("3.00"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const op = stockOperation({
      id: "op-call",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const leg = result.value.operations[0]?.pricing.legs[0];
    expect(leg?.stale).toEqual({ session: "2024-01-01" });
    expect(leg?.fairValue).not.toBeNull();
    expect(leg?.notes).toContainEqual({
      code: "stale_price",
      message: "mark carried forward from the series' last trade (ADR-0014 Q42)",
    });
  });

  it("leaves the T+0 payoff curve off an operation's pricing (ADR-0077)", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
      optionSeries: [callSeries("PETR4C28", "28.00")],
      optionPrices: [
        {
          ticker: "PETR4C28",
          session: "2024-01-02",
          asOf: at,
          average: null,
          close: decimalString("3.00"),
          trades: 10,
          tradedQuantity: 100,
        },
      ],
    };
    const op = stockOperation({
      id: "op-call",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const pricing = result.value.operations[0]?.pricing;
    expect(pricing?.legs[0]?.fairValue).not.toBeNull();
    expect(pricing?.payoff.length).toBeGreaterThan(0);
    expect(pricing).not.toHaveProperty("payoffNow");
    expect(pricing).not.toHaveProperty("probabilityOfProfit");
  });

  it("aggregates greeks across operations, signed by side and quantity", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
      optionSeries: [callSeries("PETR4C28", "28.00")],
      optionPrices: [
        {
          ticker: "PETR4C28",
          session: "2024-01-02",
          asOf: at,
          average: null,
          close: decimalString("3.00"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const longCall = stockOperation({
      id: "op-long",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: "2024-01-21",
    });
    const shortCall = stockOperation({
      id: "op-short",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [longCall, shortCall], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.totals.greeks.delta).toBe(decimalString("0.000000"));
  });

  it("aggregates a hand-computed, non-zero totals.greeks.delta from standalone positions, not stock-only operations", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null },
        { ticker: "VALE3", asOf: at, last: decimalString("60.00"), bid: null, ask: null },
      ],
    };
    const longPetr = stockOperation({
      id: "op-long-petr",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("25.00"),
        },
      ],
    });
    const shortVale = stockOperation({
      id: "op-short-vale",
      underlying: "VALE3",
      legs: [
        {
          role: "stock",
          side: "sell",
          ticker: "VALE3",
          quantity: quantity(40),
          entryPrice: decimalString("55.00"),
        },
      ],
    });
    const positions: Position[] = [
      { ticker: "PETR4", quantity: signedQuantity(100), averageCost: decimalString("25.00") },
      { ticker: "VALE3", quantity: signedQuantity(-40), averageCost: decimalString("55.00") },
    ];
    const result = markToMarket(
      { view, at, positions, operations: [longPetr, shortVale], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // A stock-only operation's own leg is excluded from totals.greeks: a
    // priced position's own signed quantity is delta 1 per share, a long 100-share position
    // contributes +100, a short 40-share position contributes -40: 100 - 40 = 60. The two
    // operations above are the same shares' attribution view and contribute nothing further.
    expect(result.value.totals.greeks).toEqual({
      delta: decimalString("60.000000"),
      gamma: decimalString("0.000000"),
      theta: decimalString("0.000000"),
      vega: decimalString("0.000000"),
      rho: decimalString("0.000000"),
    });
  });

  it("does not double count a ticker held both as a standalone position and inside an operation", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
    };
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(50),
      averageCost: decimalString("10.00"),
    };
    const op = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    const result = markToMarket(
      { view, at, positions: [position], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // ADR-0013 "totals are cash plus position values only": the operation's own
    // unrealizedPnl (100 shares * R$2.00 = R$200.00) must not add to the portfolio total on
    // top of the standalone position's own (50 shares * R$2.00 = R$100.00).
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(200_00));
    expect(result.value.positions[0]?.unrealizedPnl).toBe(centavos(100_00));
    expect(result.value.totals.unrealizedPnl).toBe(centavos(100_00));
  });

  it("does not double count a covered call's own stock leg delta against the same shares tracked as a position", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
      optionSeries: [callSeries("PETR4C28", "28.00")],
      optionPrices: [
        {
          ticker: "PETR4C28",
          session: "2024-01-02",
          asOf: at,
          average: null,
          close: decimalString("2.30"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(100),
      averageCost: decimalString("25.00"),
    };
    const op = stockOperation({
      id: "op-covered",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("25.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [position], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const callLeg = result.value.operations[0]?.pricing.legs[1];
    expect(callLeg?.leg.role).toBe("call");
    expect(callLeg?.greeks?.delta).toBe(decimalString("0.800505"));
    // The position's own 100 shares already give delta 100; the covered call's own stock
    // leg tracks the same shares and must not add its own +100 again, only the
    // short call's own delta contribution: 100 + (-1 * 1 * 0.800505) = 99.199495.
    expect(result.value.totals.greeks.delta).toBe(decimalString("99.199495"));
  });

  it("computes openOperationCount as operations.length - 1 for every operation in the same call", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
    };
    const profile: RiskProfile = {
      declaredCapital: centavos(1_000_000_00),
      limits: {
        maxLossPerOperation: decimalString("1.00"),
        maxExposurePerOperation: decimalString("1.00"),
        maxOpenOperations: 2,
        maxPremiumBought: decimalString("1.00"),
      },
    };
    const operations = [stockOperation({ id: "op-1" }), stockOperation({ id: "op-2" })];
    const result = markToMarket(
      { view, at, positions: [], operations, cash: centavos(0), riskProfile: profile },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Two operations at a limit of 2 must not breach: each operation's own
    // openOperationCount is operations.length - 1 = 1, so 1 + 1 = 2, at the limit, not over.
    expect(result.value.limitBreaches.filter((b) => b.limit === "maxOpenOperations")).toEqual([]);
  });

  it("reports a breach on the portfolio's limitBreaches when an operation exceeds a risk-profile limit", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
    };
    const tightProfile: RiskProfile = {
      declaredCapital: centavos(1_000_00),
      limits: {
        maxLossPerOperation: decimalString("0.01"),
        maxExposurePerOperation: decimalString("0.01"),
        maxOpenOperations: 5,
        maxPremiumBought: decimalString("0.01"),
      },
    };
    const result = markToMarket(
      {
        view,
        at,
        positions: [],
        operations: [stockOperation()],
        cash: centavos(0),
        riskProfile: tightProfile,
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.limitBreaches).not.toEqual([]);
    expect(result.value.limitBreaches).toEqual(result.value.operations[0]?.pricing.limitBreaches);
  });

  it("reports maxOpenOperations once on the portfolio even when every operation breaches it", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
    };
    const profile: RiskProfile = {
      declaredCapital: centavos(1_000_000_00),
      limits: {
        maxLossPerOperation: decimalString("1.00"),
        maxExposurePerOperation: decimalString("1.00"),
        maxOpenOperations: 2,
        maxPremiumBought: decimalString("1.00"),
      },
    };
    const operations = [
      stockOperation({ id: "op-1" }),
      stockOperation({ id: "op-2" }),
      stockOperation({ id: "op-3" }),
    ];
    const result = markToMarket(
      { view, at, positions: [], operations, cash: centavos(0), riskProfile: profile },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const openOperationsBreaches = result.value.limitBreaches.filter(
      (b) => b.limit === "maxOpenOperations",
    );
    expect(openOperationsBreaches).toHaveLength(1);
    expect(openOperationsBreaches[0]).toEqual({
      limit: "maxOpenOperations",
      value: decimalString("3.000000"),
      allowed: decimalString("2.000000"),
    });
  });

  it("notes no_risk_profile when none is supplied", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [stockOperation()], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toContainEqual({
      code: "no_risk_profile",
      message: "no risk profile supplied; limits not checked",
    });
  });

  it("scales a stock leg's unrealized P&L by the split factor between openedAt and the mark session", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("16.00"), bid: null, ask: null }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
    };
    const op = stockOperation({ openedAt: "2024-01-01" });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 100 old shares are worth what 200 post-split shares represent: 16.00 / 0.5 = 32.00 per
    // old share, true pnl = 100 * (32.00 - 10.00) = R$2200.00.
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(2_200_00));
  });

  it.each([
    ["a 10% bonus", "0.90909091", "11.00", "10.00", 110],
    ["a 3-for-1 split", "0.33333333", "30.00", "10.00", 300],
  ])(
    "reads %s stored at 8 decimals as whole units, matching an un-split twin (#505)",
    (_label, factor, entryBefore, entryAfter, units) => {
      const quotes = [
        { ticker: "PETR4", asOf: at, last: decimalString("12.34"), bid: null, ask: null },
      ];
      const valuationOf = (view: MarketView, held: number, entryPrice: string) => {
        const op = stockOperation({
          legs: [
            {
              role: "stock",
              side: "buy",
              ticker: "PETR4",
              quantity: quantity(held),
              entryPrice: decimalString(entryPrice),
            },
          ],
        });
        const result = markToMarket(
          { view, at, positions: [], operations: [op], cash: centavos(0) },
          provenanceBase,
        );
        if (!result.ok) throw new Error(result.error.code);
        return result.value.operations[0];
      };
      const adjusted = valuationOf(
        {
          ...baseView,
          quotes,
          corporateActions: [
            {
              ticker: "PETR4",
              exDate: "2024-01-02",
              asOf: "2024-01-02T13:00:00.000Z",
              factor: decimalString(factor),
            },
          ],
        },
        100,
        entryBefore,
      );
      const twin = valuationOf({ ...baseView, quotes }, units, entryAfter);
      expect(adjusted?.pricing.legs[0]?.leg.quantity).toBe(quantity(units));
      expect(adjusted?.unrealizedPnl).toBe(twin?.unrealizedPnl);
    },
  );

  it("rounds a half centavo on the exact cost across a 3-for-1 split (#505)", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("10.01"), bid: null, ask: null }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.33333333"),
        },
      ],
    };
    const op = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(1),
          entryPrice: decimalString("30.005"),
        },
      ],
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok && result.value.operations[0]?.unrealizedPnl).toBe(centavos(3));
  });

  function preSplitCandle(close: string) {
    return {
      ticker: "PETR4",
      timeframe: "D1" as const,
      session: "2024-01-01",
      asOf: "2024-01-01T21:00:00.000Z",
      open: decimalString(close),
      high: decimalString(close),
      low: decimalString(close),
      close: decimalString(close),
      tradedQuantity: 1000,
    };
  }

  it("rescales a stale pre-split mark onto the post-split scale before computing unrealized P&L (#279)", () => {
    const view: MarketView = {
      ...baseView,
      // PETR4 does not trade on the ex-date session: the mark is carried forward from
      // 2024-01-01, on the pre-split scale the rebased quantity no longer shares.
      candles: [preSplitCandle("20.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [stockOperation()], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 100 shares bought at 10.00 and worth 20.00 the last time they traded: R$1000.00. The
    // unrescaled mark read 20.00 against 200 effective shares at 5.00, R$3000.00.
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(1_000_00));
    expect(result.value.operations[0]?.pricing.notes).toContainEqual(
      expect.objectContaining({ code: "stale_price_across_corporate_action" }),
    );
  });

  it("rescales a residue-only leg's stale pre-grouping mark too (#279)", () => {
    const view: MarketView = {
      ...baseView,
      candles: [preSplitCandle("10.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("1000"),
        } satisfies CorporateActionFactor,
      ],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [stockOperation()], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 100 shares at 10.00, last traded at 10.00: no gain. Unrescaled, the 10.00 mark sat
    // against a 10,000.00 effective entry on 0.1 effective shares, −R$99,900.00.
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(0));
    expect(result.value.operations[0]?.pricing.notes).toContainEqual(
      expect.objectContaining({ code: "stale_price_across_corporate_action" }),
    );
  });

  it("refuses a non-positive factor between a stale mark and the operation's own opening (#279)", () => {
    const view: MarketView = {
      ...baseView,
      candles: [preSplitCandle("20.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0"),
        } satisfies CorporateActionFactor,
      ],
    };
    const result = markToMarket(
      {
        view,
        at,
        positions: [],
        operations: [stockOperation({ openedAt: "2024-01-02" })],
        cash: centavos(0),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  const twoForOne: CorporateActionFactor = {
    ticker: "PETR4",
    exDate: "2024-01-02",
    asOf: "2024-01-02T13:00:00.000Z",
    factor: decimalString("0.5"),
  };

  it("prices the pricing aggregates from a stale pre-split price on the post-split scale (#285)", () => {
    const view: MarketView = {
      ...baseView,
      candles: [preSplitCandle("20.00")],
      corporateActions: [twoForOne],
    };
    const riskProfile: RiskProfile = {
      declaredCapital: centavos(10_000_00),
      limits: {
        maxLossPerOperation: decimalString("1"),
        maxExposurePerOperation: decimalString("0.3"),
        maxOpenOperations: 5,
        maxPremiumBought: decimalString("1"),
      },
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [stockOperation()], cash: centavos(0), riskProfile },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const pricing = result.value.operations[0]?.pricing;
    // 200 effective shares at the rescaled 10.00, not at the 20.00 they last traded at.
    expect(pricing?.spot).toBe(decimalString("10.00"));
    expect(pricing?.netPremium).toBe(centavos(-2_000_00));
    expect(pricing?.maxLoss).toBe(centavos(2_000_00));
    expect(pricing?.breakEvens).toEqual([decimalString("10.00")]);
    expect(pricing?.payoff).toContainEqual({
      underlying: decimalString("10.00"),
      pnl: centavos(0),
    });
    expect(pricing?.limitBreaches).toEqual([]);
    expect(result.value.limitBreaches).toEqual([]);
    expect(pricing?.legs[0]?.price).toBe(decimalString("20.00"));
    expect(pricing?.notes).toContainEqual(
      expect.objectContaining({ code: "stale_price_across_corporate_action" }),
    );
  });

  it("solves an option leg against a stale pre-split spot rescaled onto the post-split strike's scale (#285)", () => {
    const series: OptionSeries = {
      ...callSeries("PETR4C56", "56.00"),
      asOf: "2024-01-01T21:00:00.000Z",
    };
    const freshOptionPrice = {
      ticker: "PETR4C56",
      session: "2024-01-02",
      asOf: at,
      average: null,
      close: decimalString("3.00"),
      trades: 1,
      tradedQuantity: 1,
    };
    const op = stockOperation({
      id: "op-call",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C56",
          quantity: quantity(100),
          entryPrice: decimalString("5.00"),
        },
      ],
      expiry: "2024-01-21",
    });
    const markWith = (candles: MarketView["candles"]) =>
      markToMarket(
        {
          view: {
            ...baseView,
            candles,
            corporateActions: [twoForOne],
            optionSeries: [series],
            optionPrices: [freshOptionPrice],
          },
          at,
          positions: [],
          operations: [op],
          cash: centavos(0),
        },
        provenanceBase,
      );
    // The underlying did not trade on the ex-date: its spot is carried from 60.00 the session
    // before, while the strike is already derived onto the post-split 28.00.
    const stale = markWith([preSplitCandle("60.00")]);
    const fresh = markWith([
      { ...preSplitCandle("30.00"), session: "2024-01-02", asOf: "2024-01-02T21:00:00.000Z" },
    ]);
    expect(stale.ok && fresh.ok).toBe(true);
    if (!stale.ok || !fresh.ok) return;
    const staleLeg = stale.value.operations[0]?.pricing.legs[0];
    const freshLeg = fresh.value.operations[0]?.pricing.legs[0];
    expect(stale.value.operations[0]?.pricing.spot).toBe(decimalString("30.00"));
    expect(staleLeg?.notes).toContainEqual(
      expect.objectContaining({ code: "option_strike_derived_across_corporate_action" }),
    );
    expect(freshLeg?.impliedVolatility).not.toBeNull();
    expect(staleLeg?.impliedVolatility).toBe(freshLeg?.impliedVolatility);
    expect(staleLeg?.fairValue).toBe(freshLeg?.fairValue);
    expect(staleLeg?.greeks).toEqual(freshLeg?.greeks);
    expect(stale.value.operations[0]?.pricing.payoff).toEqual(
      fresh.value.operations[0]?.pricing.payoff,
    );
    expect(stale.value.operations[0]?.unrealizedPnl).toBe(fresh.value.operations[0]?.unrealizedPnl);
  });

  it("refuses a non-positive factor between a stale spot and the mark session (#285)", () => {
    const view: MarketView = {
      ...baseView,
      candles: [preSplitCandle("20.00")],
      corporateActions: [{ ...twoForOne, factor: decimalString("-1") }],
    };
    const result = markToMarket(
      {
        view,
        at,
        positions: [],
        operations: [stockOperation({ openedAt: "2024-01-02" })],
        cash: centavos(0),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual(
      expect.objectContaining({ code: "invalid_input", path: "corporateActions[].factor" }),
    );
  });

  function residueOnlyCallMark(priceSession: string, factors: CorporateActionFactor[]) {
    const markAt = "2024-01-04T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: markAt, last: decimalString("30.00"), bid: null, ask: null },
      ],
      optionSeries: [callSeries("PETR4C28", "28.00")],
      optionPrices: [
        {
          ticker: "PETR4C28",
          session: priceSession,
          asOf: `${priceSession}T21:00:00.000Z`,
          average: null,
          close: decimalString("3.00"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
      corporateActions: factors,
    };
    const op = stockOperation({
      id: "op-call",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-21",
      openedAt: "2024-01-03",
    });
    return markToMarket(
      { view, at: markAt, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
  }

  const thousandToOne: CorporateActionFactor = {
    ticker: "PETR4",
    exDate: "2024-01-04",
    asOf: "2024-01-04T13:00:00.000Z",
    factor: decimalString("1000"),
  };

  it("names the rescale of a residue-only leg's stale mark even when the spot itself is fresh (#285)", () => {
    const result = residueOnlyCallMark("2024-01-03", [thousandToOne]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 0.1 effective calls bought at an effective 2,000.00, last traded at 3.00 before the
    // grouping, 3,000.00 after it: R$100.00.
    expect(result.value.operations[0]?.pricing.spot).toBe(decimalString("30.00"));
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(100_00));
    expect(result.value.operations[0]?.pricing.notes).toContainEqual(
      expect.objectContaining({ code: "stale_price_across_corporate_action" }),
    );
  });

  it("refuses a non-positive factor between a residue-only leg's stale mark and its opening (#285)", () => {
    const result = residueOnlyCallMark("2024-01-02", [
      {
        ...thousandToOne,
        exDate: "2024-01-03",
        asOf: "2024-01-03T13:00:00.000Z",
        factor: decimalString("0"),
      },
      thousandToOne,
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("rebases a covered call's stock leg quantity across a 2:1 split (ADR-0014 Q51)", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("10.00"), bid: null, ask: null }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [callSeries("PETR4C28", "28.00")],
      optionPrices: [
        {
          ticker: "PETR4C28",
          session: "2024-01-02",
          asOf: at,
          average: null,
          close: decimalString("0.50"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const op = stockOperation({
      openedAt: "2024-01-01",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("20.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const stockLeg = result.value.operations[0]?.pricing.legs[0];
    // Pre-split 100 shares are 200 post-split shares; the legInput fed to pricing must carry
    // the post-split count, or exposure/greeks/maxLoss read off by the split factor.
    expect(stockLeg?.leg.quantity).toBe(quantity(200));
    expect(stockLeg?.greeks?.delta).toBe(decimalString("1.000000"));
    const optionLeg = result.value.operations[0]?.pricing.legs[1];
    // The option leg rebases the same way the stock leg does: pre-split 1 contract is 2 post-split contracts.
    expect(optionLeg?.leg.quantity).toBe(quantity(2));
    // The stock entry price is rebased to the post-split scale too (20.00 * 0.5 = 10.00), so
    // marking at the post-split spot of 10.00 shows no phantom gain on the stock leg from the
    // split itself; the short call's own entry premium rebases to 2.00 * 0.5 = 1.00, so
    // (1.00 - 0.50) * 2 effective contracts = 100 centavos of unrealized gain.
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(100));
  });

  it("prices standalone positions, aggregating equity and unrealized P&L with cash", () => {
    const view: MarketView = {
      ...baseView,
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-02",
          asOf: at,
          open: decimalString("12.00"),
          high: decimalString("12.00"),
          low: decimalString("12.00"),
          close: decimalString("12.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(100),
      averageCost: decimalString("10.00"),
    };
    const result = markToMarket(
      { view, at, positions: [position], operations: [], cash: centavos(1_000_00) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.positions[0]?.value).toBe(centavos(1_200_00));
    expect(result.value.positions[0]?.unrealizedPnl).toBe(centavos(200_00));
    expect(result.value.totals.equity).toBe(centavos(1_000_00 + 1_200_00));
    expect(result.value.totals.unrealizedPnl).toBe(centavos(200_00));
  });

  it("flags a short position with a negative value and gains when the price falls", () => {
    const view: MarketView = {
      ...baseView,
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-02",
          asOf: at,
          open: decimalString("8.00"),
          high: decimalString("8.00"),
          low: decimalString("8.00"),
          close: decimalString("8.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(-100),
      averageCost: decimalString("10.00"),
    };
    const result = markToMarket(
      { view, at, positions: [position], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.positions[0]?.value).toBe(centavos(-800_00));
    expect(result.value.positions[0]?.unrealizedPnl).toBe(centavos(200_00));
  });

  it("reports no_market_price and a null value/unrealizedPnl for an unpriced position", () => {
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(100),
      averageCost: decimalString("10.00"),
    };
    const result = markToMarket(
      { view: baseView, at, positions: [position], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.positions[0]?.value).toBeNull();
    expect(result.value.positions[0]?.unrealizedPnl).toBeNull();
    expect(result.value.notes).toContainEqual({
      code: "no_market_price",
      message: "no visible market price for position(s): PETR4",
    });
  });

  it("returns invalid_input for a duplicate operation id", () => {
    const op = stockOperation();
    const result = markToMarket(
      { view: baseView, at, positions: [], operations: [op, op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operations",
      message: "duplicate operation id op-1",
    });
  });

  it("returns invalid_input for a duplicate position ticker", () => {
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(100),
      averageCost: decimalString("10.00"),
    };
    const result = markToMarket(
      { view: baseView, at, positions: [position, position], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "positions",
      message: "duplicate position for PETR4",
    });
  });

  it("returns invalid_input when a stock-only operation carries an expiry", () => {
    const op = stockOperation({ expiry: "2024-01-21" });
    const result = markToMarket(
      { view: baseView, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operations[0].expiry",
      message: "a stock-only operation must not have an expiry",
    });
  });

  it("returns invalid_input when an operation with option legs has no expiry", () => {
    const op = stockOperation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: null,
    });
    const view: MarketView = { ...baseView, optionSeries: [callSeries("PETR4C28", "28.00")] };
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operations[0].expiry",
      message: "an operation with option legs must have an expiry",
    });
  });

  it("returns invalid_input when the operation's underlying spot is not positive", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("0.00"), bid: null, ask: null }],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [stockOperation()], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operations[0].spot",
      message: "the underlying's spot must be positive",
    });
  });

  it("contributes zero unrealized P&L for a leg with neither a price nor a fair value", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
      optionSeries: [callSeries("PETR4C28", "28.00")],
    };
    const op = stockOperation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(0));
  });

  it("names the operation on the portfolio's no_market_price note", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
      optionSeries: [callSeries("PETR4C28", "28.00")],
    };
    const op = stockOperation({
      id: "op-unpriced-leg",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toContainEqual({
      code: "no_market_price",
      message: "operation op-unpriced-leg has at least one leg with no visible market price",
    });
  });

  it("adds a priced stock position's signed quantity to totals.greeks.delta", () => {
    const view: MarketView = {
      ...baseView,
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-02",
          asOf: at,
          open: decimalString("12.00"),
          high: decimalString("12.00"),
          low: decimalString("12.00"),
          close: decimalString("12.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(-30),
      averageCost: decimalString("10.00"),
    };
    const result = markToMarket(
      { view, at, positions: [position], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.totals.greeks.delta).toBe(decimalString("-30.000000"));
  });

  it("does not add an unpriced position's quantity to totals.greeks.delta", () => {
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(30),
      averageCost: decimalString("10.00"),
    };
    const result = markToMarket(
      { view: baseView, at, positions: [position], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.totals.greeks.delta).toBe(decimalString("0.000000"));
  });

  it("flags a stale mark on a standalone position with the session of its last trade", () => {
    const view: MarketView = {
      ...baseView,
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-01",
          asOf: at,
          open: decimalString("12.00"),
          high: decimalString("12.00"),
          low: decimalString("12.00"),
          close: decimalString("12.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const position: Position = {
      ticker: "PETR4",
      quantity: signedQuantity(100),
      averageCost: decimalString("10.00"),
    };
    const result = markToMarket(
      { view, at, positions: [position], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.positions[0]?.stale).toEqual({ session: "2024-01-01" });
    expect(result.value.positions[0]?.notes).toContainEqual({
      code: "stale_price",
      message: "mark carried forward from the series' last trade (ADR-0014 Q42)",
    });
  });

  it("marks a standalone option position from its own series' day price, stale with its session, #26", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [callSeries("PETRA12", "12.00")],
      optionPrices: [
        {
          ticker: "PETRA12",
          session: "2024-01-01",
          asOf: "2024-01-01T21:00:00.000Z",
          average: decimalString("0.40"),
          close: decimalString("0.50"),
          trades: 3,
          tradedQuantity: 300,
        },
      ],
    };
    const position: Position = {
      ticker: "PETRA12",
      quantity: signedQuantity(-100),
      averageCost: decimalString("0.80"),
    };
    const result = markToMarket(
      { view, at, positions: [position], operations: [], cash: centavos(10_000) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [valued] = result.value.positions;
    expect(valued?.price).toBe("0.50");
    expect(valued?.priceSource).toBe("close");
    expect(valued?.stale).toEqual({ session: "2024-01-01" });
    expect(valued?.value).toBe(-5000);
    expect(valued?.unrealizedPnl).toBe(3000);
    expect(result.value.totals.equity).toBe(5000);
    // A bare position carries no greeks; an option's delta is not one per share, so only the
    // operations holding it can contribute it.
    expect(result.value.totals.greeks.delta).toBe("0.000000");
  });

  it("returns missing_instrument when the operation's underlying has no visible spot", () => {
    const result = markToMarket(
      { view: baseView, at, positions: [], operations: [stockOperation()], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({ code: "missing_instrument", ticker: "PETR4" });
  });

  it("marks a covered call's expired short leg at intrinsic with settlement_pending instead of aborting", () => {
    const markAt = "2024-01-10T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: markAt, last: decimalString("30.00"), bid: null, ask: null },
      ],
      optionSeries: [{ ...callSeries("PETR4C28", "28.00"), expiry: "2024-01-05" }],
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-05",
          asOf: "2024-01-05T21:00:00.000Z",
          open: decimalString("30.00"),
          high: decimalString("30.00"),
          low: decimalString("30.00"),
          close: decimalString("30.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const op = stockOperation({
      id: "op-covered",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("25.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-05",
    });
    const result = markToMarket(
      { view, at: markAt, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionLeg = result.value.operations[0]?.pricing.legs[1];
    expect(optionLeg?.price).toBeNull();
    expect(optionLeg?.fairValue).toBe(decimalString("2.00"));
    expect(optionLeg?.greeks).toBeNull();
    expect(optionLeg?.notes).toContainEqual({
      code: "settlement_pending",
      message:
        "the operation's listed expiry has passed; valued at intrinsic pending settlement (ADR-0014 Q41)",
    });
    // The stock leg is unaffected and keeps marking normally through `at`.
    const stockLeg = result.value.operations[0]?.pricing.legs[0];
    expect(stockLeg?.price).toBe(decimalString("30.00"));
    // Aggregated at the operation level next to no_market_price: a caller
    // reading pricing.notes must not have to walk every leg to notice a settlement is pending.
    expect(result.value.operations[0]?.pricing.notes).toContainEqual({
      code: "settlement_pending",
      message:
        "at least one leg's listed expiry has passed; valued at intrinsic pending settlement",
    });
  });

  it("caps a long call's factor window at its own expiry: a split ex-dated after expiry never rebases it", () => {
    const markAt = "2024-01-10T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      optionSeries: [{ ...callSeries("PETR4C28", "28.00"), expiry: "2024-01-05" }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-08",
          asOf: "2024-01-08T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-05",
          asOf: "2024-01-05T21:00:00.000Z",
          open: decimalString("30.00"),
          high: decimalString("30.00"),
          low: decimalString("30.00"),
          close: decimalString("30.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const op = stockOperation({
      id: "op-expired-call",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-05",
      openedAt: "2024-01-02",
    });
    const result = markToMarket(
      { view, at: markAt, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(0));
    const optionLeg = result.value.operations[0]?.pricing.legs[0];
    expect(optionLeg?.fairValue).toBe(decimalString("2.00"));
    expect(
      optionLeg?.notes.some((n) => n.code === "option_strike_derived_across_corporate_action"),
    ).toBe(false);
  });

  it("derives a strike exactly on the series' own last session, stably, even marked days later", () => {
    const markAt = "2024-01-10T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      optionSeries: [{ ...callSeries("PETR4C28", "28.00"), expiry: "2024-01-05" }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-05",
          asOf: "2024-01-05T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-05",
          asOf: "2024-01-05T21:00:00.000Z",
          open: decimalString("30.00"),
          high: decimalString("30.00"),
          low: decimalString("30.00"),
          close: decimalString("30.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const op = stockOperation({
      id: "op-expired-call-on-expiry-split",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-05",
      openedAt: "2024-01-02",
    });
    const result = markToMarket(
      { view, at: markAt, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // A factor ex-dated exactly on the series' own last session can never get an epoch of its
    // own, since the series ceases to exist at that very session — comparing against the
    // uncapped mark session (01-10) instead of `through = min(atSession, expiry) = 01-05` would
    // have wrongly read this as "unconfirmed" days after it should have derived.
    const optionLeg = result.value.operations[0]?.pricing.legs[0];
    // Intrinsic at the derived strike (30.00 - 14.00 = 16.00), pinning the strike indirectly;
    // `leg.quantity` is the rebased, floored effective count `priceLegsAt` actually priced.
    expect(optionLeg?.fairValue).toBe(decimalString("16.00"));
    expect(optionLeg?.leg.quantity).toBe(quantity(200));
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(300000));
    expect(
      optionLeg?.notes.some((n) => n.code === "option_strike_derived_across_corporate_action"),
    ).toBe(true);
  });

  it("prices a short call normally, never at intrinsic, before its own expiry session's close", () => {
    const expirySessionOpen = "2024-01-05T13:00:00.000Z";
    const expirySessionClose = "2024-01-05T21:00:00.000Z";
    const sweep: Record<string, boolean> = {
      "2024-01-05T13:00:00.000Z": false,
      "2024-01-05T15:00:00.000Z": false,
      "2024-01-05T21:00:00.000Z": true,
      "2024-01-05T21:00:00.001Z": true,
      "2024-01-06T21:00:00.000Z": true,
    };
    for (const [markAt, expectSettlementPending] of Object.entries(sweep)) {
      const view: MarketView = {
        ...baseView,
        quotes: [
          {
            ticker: "PETR4",
            asOf: expirySessionOpen,
            last: decimalString("30.00"),
            bid: null,
            ask: null,
          },
        ],
        optionSeries: [{ ...callSeries("PETR4C28", "28.00"), expiry: "2024-01-05" }],
        optionPrices: [
          {
            ticker: "PETR4C28",
            session: "2024-01-04",
            asOf: expirySessionOpen,
            average: null,
            close: decimalString("2.30"),
            trades: 1,
            tradedQuantity: 1,
          },
        ],
        candles: [
          {
            ticker: "PETR4",
            timeframe: "D1",
            session: "2024-01-05",
            asOf: expirySessionClose,
            open: decimalString("30.00"),
            high: decimalString("30.00"),
            low: decimalString("30.00"),
            close: decimalString("30.00"),
            tradedQuantity: 1000,
          },
        ],
      };
      const op = stockOperation({
        id: "op-covered",
        legs: [
          {
            role: "stock",
            side: "buy",
            ticker: "PETR4",
            quantity: quantity(100),
            entryPrice: decimalString("25.00"),
          },
          {
            role: "call",
            side: "sell",
            ticker: "PETR4C28",
            quantity: quantity(1),
            entryPrice: decimalString("2.00"),
          },
        ],
        expiry: "2024-01-05",
      });
      const result = markToMarket(
        { view, at: markAt, positions: [], operations: [op], cash: centavos(0) },
        provenanceBase,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const optionLeg = result.value.operations[0]?.pricing.legs[1];
      const hasSettlementPending =
        optionLeg?.notes.some((n) => n.code === "settlement_pending") ?? false;
      expect(hasSettlementPending).toBe(expectSettlementPending);
      if (expectSettlementPending) {
        expect(optionLeg?.greeks).toBeNull();
      } else {
        expect(optionLeg?.greeks).not.toBeNull();
      }
    }
  });

  it("values an expired operation's option legs at zero unrealizedPnl with a note, instead of aborting, when its expiry session has no underlying candle", () => {
    const markAt = "2024-01-10T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: markAt, last: decimalString("30.00"), bid: null, ask: null },
      ],
      optionSeries: [{ ...callSeries("PETR4C28", "28.00"), expiry: "2024-01-05" }],
    };
    const op = stockOperation({
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-05",
    });
    const result = markToMarket(
      { view, at: markAt, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.operations[0]?.pricing.legs).toEqual([]);
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(0));
    expect(result.value.operations[0]?.pricing.notes).toContainEqual({
      code: "no_market_price",
      message:
        "the operation's listed expiry has passed and no expiry-session candle is visible; at least one leg is excluded from pricing.legs and contributes zero unrealizedPnl pending that data",
    });
  });

  it("keeps valuing every other operation in the same call when one operation's expiry candle is missing", () => {
    const markAt = "2024-01-10T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: markAt, last: decimalString("30.00"), bid: null, ask: null },
      ],
      optionSeries: [{ ...callSeries("PETR4C28", "28.00"), expiry: "2024-01-05" }],
    };
    const broken = stockOperation({
      id: "op-broken",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-05",
    });
    const healthy = stockOperation({ id: "op-healthy" });
    const result = markToMarket(
      { view, at: markAt, positions: [], operations: [broken, healthy], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.operations[1]?.pricing.spot).toBe(decimalString("30.00"));
    expect(result.value.operations[1]?.unrealizedPnl).toBe(centavos(2_000_00));
  });

  it("indexes an invalid-spot error by the operation's position in the operations array", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null },
        { ticker: "VALE3", asOf: at, last: decimalString("0.00"), bid: null, ask: null },
      ],
    };
    const opA = stockOperation({ id: "op-a" });
    const opB = stockOperation({
      id: "op-b",
      underlying: "VALE3",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "VALE3",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [opA, opB], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operations[1].spot",
      message: "the underlying's spot must be positive",
    });
  });

  it("indexes a leg-level pricing error as operations[i].legs[j], not a bare legs.strike", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
      optionSeries: [{ ...callSeries("PETR4C28", "28.00"), strike: decimalString("0.00") }],
    };
    const op = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("25.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "operations[0].legs[1].strike",
      message: "a listed strike must be positive",
    });
  });

  it("returns insufficient_data when the calendar does not cover the mark instant", () => {
    const result = markToMarket(
      {
        view: { ...baseView, calendar: [] },
        at,
        positions: [],
        operations: [stockOperation()],
        cash: centavos(0),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("insufficient_data");
  });

  it("returns invalid_input for a non-positive corporate-action factor visible to a leg", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.00"),
        } satisfies CorporateActionFactor,
      ],
    };
    const result = markToMarket(
      {
        view,
        at,
        positions: [],
        operations: [stockOperation({ openedAt: "2024-01-01" })],
        cash: centavos(0),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "corporateActions[].factor",
      message: "a corporate-action factor must be positive",
    });
  });

  it("values a stock leg dissolved below one effective unit by a grouping instead of throwing", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("120.00"), bid: null, ask: null }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("10"),
        } satisfies CorporateActionFactor,
      ],
    };
    const op = stockOperation({
      openedAt: "2024-01-01",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(5),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 5 pre-grouping shares over a 10:1 grouping dissolve to 0.5 effective shares: no Quantity
    // can represent that, so the leg is excluded from pricing.legs and the aggregate greeks and
    // payoff, but its residual value is still folded into unrealizedPnl on the unrounded 0.5
    // (effective entry 10.00 * 10 = 100.00; mark 120.00; (120 - 100) * 0.5 = R$10.00).
    expect(result.value.operations[0]?.pricing.legs).toEqual([]);
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(1000));
    expect(result.value.operations[0]?.pricing.notes).toContainEqual({
      code: "less_than_one_effective_unit",
      message:
        "a corporate-action factor leaves at least one leg with less than one effective unit; excluded from pricing.legs and the aggregate greeks/payoff, its residual value is folded into unrealizedPnl",
    });
  });

  it("drops an option leg a corporate-action factor dissolves below one effective unit, instead of refusing the whole mark", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
      optionSeries: [callSeries("PETR4C28", "28.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("10"),
        } satisfies CorporateActionFactor,
      ],
    };
    const op = stockOperation({
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-21",
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.operations[0]?.pricing.legs).toHaveLength(0);
    expect(result.value.operations[0]?.pricing.notes).toContainEqual(
      expect.objectContaining({ code: "less_than_one_effective_unit" }),
    );
  });

  it("returns invalid_input, never throwing, when a near-zero corporate-action factor overflows a safe integer effective quantity", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.000000000000001"),
        } satisfies CorporateActionFactor,
      ],
    };
    const op = stockOperation({ openedAt: "2024-01-01" });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("returns invalid_input, never throwing, when a corrupt corporate-action factor leaves a safe unit count whose centavos overflow a safe integer", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-02",
          asOf: "2024-01-02T21:00:00.000Z",
          open: decimalString("12.00"),
          high: decimalString("12.00"),
          low: decimalString("12.00"),
          close: decimalString("12.00"),
          tradedQuantity: 1000,
        },
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.000000000001"),
        } satisfies CorporateActionFactor,
      ],
    };
    const op = stockOperation({ openedAt: "2024-01-01" });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({ path: "operations[0].legs[0]" });
  });

  it("returns invalid_input, never throwing, when a leg's entry price makes its unrealized P&L overflow a safe integer of centavos", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("12.00"), bid: null, ask: null }],
    };
    const op = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("99999999999999.99"),
        },
      ],
    });
    const result = markToMarket(
      { view, at, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({ path: "operations[0]" });
  });

  it("returns insufficient_data when an expired operation's expiry session is missing from the calendar", () => {
    const shortCalendar: TradingSession[] = [
      { date: "2024-01-02", open: "2024-01-02T13:00:00.000Z", close: "2024-01-02T21:00:00.000Z" },
      { date: "2024-01-10", open: "2024-01-10T13:00:00.000Z", close: "2024-01-10T21:00:00.000Z" },
    ];
    const view: MarketView = {
      ...baseView,
      calendar: shortCalendar,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("30.00"), bid: null, ask: null }],
      optionSeries: [{ ...callSeries("PETR4C28", "28.00"), expiry: "2024-01-05" }],
    };
    const op = stockOperation({
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-05",
    });
    const result = markToMarket(
      { view, at: "2024-01-10T21:00:00.000Z", positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("insufficient_data");
  });

  it("returns invalid_input for a duplicate calendar date", () => {
    const view: MarketView = {
      ...baseView,
      calendar: [...calendar, calendar[0] as TradingSession],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "view.calendar",
      message: "duplicate calendar date 2024-01-02",
    });
  });

  it("returns invalid_input for two corporate-action rows sharing a (ticker, exDate)", () => {
    const view: MarketView = {
      ...baseView,
      corporateActions: [
        { ticker: "PETR4", exDate: "2024-01-05", asOf: at, factor: decimalString("0.5") },
        { ticker: "PETR4", exDate: "2024-01-05", asOf: at, factor: decimalString("0.5") },
      ],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "view.corporateActions",
      message: "duplicate corporate action for PETR4|2024-01-05",
    });
  });

  it("returns invalid_input for a duplicate (ticker, timeframe, asOf) candle", () => {
    const candle = {
      ticker: "PETR4",
      timeframe: "D1" as const,
      session: "2024-01-02",
      asOf: at,
      open: decimalString("10.00"),
      high: decimalString("10.00"),
      low: decimalString("10.00"),
      close: decimalString("10.00"),
      tradedQuantity: 100,
    };
    const view: MarketView = {
      ...baseView,
      candles: [candle, { ...candle, close: decimalString("11.00") }],
    };
    const result = markToMarket(
      { view, at, positions: [], operations: [], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "view.candles",
      message: `duplicate candle for PETR4|D1|${at}`,
    });
  });
});

// ADR-0063 / #307: settlement at an index close of 185 000 against a 183 000 strike pays
// 2 000 points x R$ 0,01/point = R$ 20,00 per contract, not 2 000 reais.
describe("markToMarket with an index option's priceFactor (#307)", () => {
  it("values an expired index-option leg's intrinsic at R$ 20,00, not 2 000 points", () => {
    const markAt = "2024-01-10T21:00:00.000Z";
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "IBOV", asOf: markAt, last: decimalString("185000.00"), bid: null, ask: null },
      ],
      optionSeries: [
        {
          ticker: "IBOVA183",
          underlying: "IBOV",
          right: "call",
          strike: decimalString("183000"),
          expiry: "2024-01-05",
          style: "european",
          asOf: at,
          priceFactor: decimalString("100"),
        },
      ],
      candles: [
        {
          ticker: "IBOV",
          timeframe: "D1",
          session: "2024-01-05",
          asOf: "2024-01-05T21:00:00.000Z",
          open: decimalString("184000"),
          high: decimalString("186000"),
          low: decimalString("184000"),
          close: decimalString("185000"),
          tradedQuantity: 1,
        },
      ],
    };
    const op: Operation = {
      id: "op-ibov",
      underlying: "IBOV",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(1),
          entryPrice: decimalString("193.05"),
        },
      ],
      expiry: "2024-01-05",
      openedAt: "2024-01-02",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = markToMarket(
      { view, at: markAt, positions: [], operations: [op], cash: centavos(0) },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const optionLeg = result.value.operations[0]?.pricing.legs[0];
    expect(optionLeg?.fairValue).toBe(decimalString("20.00"));
  });
});

describe("markToMarket totals past a safe integer of centavos (#344)", () => {
  const view: MarketView = {
    ...baseView,
    quotes: [
      { ticker: "PETR4", asOf: at, last: decimalString("10000.00"), bid: null, ask: null },
      { ticker: "VALE3", asOf: at, last: decimalString("10000.00"), bid: null, ask: null },
    ],
  };
  const position = (ticker: string, units: number): Position => ({
    ticker,
    quantity: signedQuantity(units),
    averageCost: decimalString("0.01"),
  });

  // 5e9 shares x R$10,000.00 = 5e15 centavos each, a safe integer; the two summed are not.
  it("refuses equity and unrealized P&L totals whose sum overflows, never throwing", () => {
    const result = markToMarket(
      {
        view,
        at,
        positions: [position("PETR4", 5_000_000_000), position("VALE3", 5_000_000_000)],
        operations: [],
        cash: centavos(0),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "positions" });
  });

  it("refuses a single position whose value overflows, never throwing", () => {
    const result = markToMarket(
      {
        view,
        at,
        positions: [position("PETR4", 1_000_000_000_000)],
        operations: [],
        cash: centavos(0),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "positions[0]" });
  });
});
