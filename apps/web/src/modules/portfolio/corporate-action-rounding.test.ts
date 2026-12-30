import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  centavosSchema,
  decimalStringSchema,
  instantSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";
import { engine, type CorporateActionFactor, type MarketView } from "@fetha/engine";

import type { LedgerFill } from "./bookkeeping";
import { factorsVisibleAt, rebaseByFactor, rollHoldings } from "./corporate-action-basis";
import { coveringShares } from "./covering-shares";
import { planOperation, toEngineOperation, type OperationState } from "./operation-plan";
import { realizedResultOf } from "./realized-result";
import { closingQuantities } from "./settlement-plan";

const PETR4 = tickerSchema.parse("PETR4");
const OPENED = sessionDateSchema.parse("2026-09-01");
const EX_DATE = sessionDateSchema.parse("2026-09-15");
const AFTER = sessionDateSchema.parse("2026-09-16");
const TODAY = sessionDateSchema.parse("2026-10-01");

function factorsOf(factor: string, exDate = EX_DATE): CorporateActionFactor[] {
  return [
    {
      ticker: PETR4,
      exDate,
      factor: decimalStringSchema.parse(factor),
      asOf: instantSchema.parse(`${exDate}T13:00:00.000Z`),
    },
  ];
}

function stockFill(
  side: "buy" | "sell",
  quantity: number,
  price: string,
  session = OPENED,
): LedgerFill {
  return {
    ticker: PETR4,
    assetClass: "stock",
    side,
    quantity,
    price: decimalStringSchema.parse(price),
    session,
    seq: session === OPENED ? 1 : 2,
    expiry: null,
    costsCentavos: 0,
  };
}

// The legs `planOperation` hands the screens and the engine for one purchase.
function legsToday(
  quantity: number,
  price: string,
  factors: readonly CorporateActionFactor[],
  today = TODAY,
) {
  const plan = planOperation(
    [stockFill("buy", quantity, price)],
    new Map(),
    new Map([[PETR4, factors]]),
    today,
  );
  if (!plan.ok) throw new Error(plan.reason);
  return plan.state;
}

function stockState(
  quantity: number,
  entryPrice: string,
  role: "stock" | "call" = "stock",
): Pick<OperationState, "legs" | "openedAt" | "expiry"> {
  return {
    openedAt: OPENED,
    expiry: role === "stock" ? null : sessionDateSchema.parse("2026-09-10"),
    legs: [
      {
        role,
        side: "buy",
        ticker: PETR4,
        quantity: quantitySchema.parse(quantity),
        entryPrice: decimalStringSchema.parse(entryPrice),
      },
    ],
  };
}

function holdingAfter(factor: string, quantity: number, price: string) {
  const { holdings, refused } = rollHoldings([stockFill("buy", quantity, price)], TODAY, () =>
    factorsOf(factor),
  );
  return { holding: holdings[0], skipped: refused.size > 0 };
}

describe("a factor stored at 8 decimals (#505)", () => {
  it("rebases 100 DIRR3 to 300 with the cost conserved", () => {
    const { holding, skipped } = holdingAfter("0.33333333", 100, "30.00");
    expect(skipped).toBe(false);
    expect(holding?.position.quantity).toBe(300);
    expect(new Decimal(holding?.position.averageCost ?? "0").eq(10)).toBe(true);
  });

  it("rebases 100 ITUB4 across its 2025-12-26 bonus of 3 for 100 to a whole count", () => {
    // corporate-action-history.json: 100 shares become 103.
    const { holding, skipped } = holdingAfter("0.97087379", 100, "30.00");
    expect(skipped).toBe(false);
    expect(holding?.position.quantity).toBe(103);
  });

  it("delivers the whole shares of a real fraction", () => {
    const { holding, skipped } = holdingAfter("0.90909091", 105, "11.00");
    expect(skipped).toBe(false);
    expect(holding?.position.quantity).toBe(115);
  });

  it("closes an operation bought before a 3:1 split and sold after it", () => {
    const fills = [stockFill("buy", 100, "30.00"), stockFill("sell", 300, "11.00", AFTER)];
    const factors = factorsOf("0.33333333");
    const plan = planOperation(fills, new Map(), new Map([[PETR4, factors]]));
    expect(plan.ok && plan.state).toMatchObject({ status: "closed", legs: [] });
    expect(realizedResultOf(fills, { openedAt: OPENED, status: "closed" }, factors)).toEqual({
      kind: "realized",
      value: centavosSchema.parse(30_000),
    });
  });

  it("closes an option leg at its whole count", () => {
    const closing = closingQuantities(
      [
        {
          leg: {
            role: "call",
            side: "buy",
            ticker: PETR4,
            quantity: quantitySchema.parse(100),
            entryPrice: decimalStringSchema.parse("2.50"),
          },
          outcome: "expired_worthless",
          intrinsicValue: decimalStringSchema.parse("0"),
          fills: [],
          residualValue: centavosSchema.parse(0),
          cashSettlementValue: null,
        },
      ],
      { openedAt: OPENED, expiry: TODAY, factors: factorsOf("0.90909091") },
    );
    expect(closing?.get(PETR4)).toBe(110);
  });

  it("locks 300 covering shares, not 301", () => {
    expect(
      coveringShares({
        operation: { openedAt: OPENED, status: "open" },
        fills: [
          stockFill("buy", 100, "30.00"),
          { ...stockFill("sell", 100, "1"), assetClass: "option" as const, expiry: TODAY },
        ],
        state: {
          ...stockState(300, "10.00"),
          underlying: PETR4,
          basisAt: EX_DATE,
          status: "open",
          closedAt: null,
          legs: [
            ...stockState(300, "10.00").legs,
            ...stockState(300, "1", "call").legs.map((leg) => ({ ...leg, side: "sell" as const })),
          ],
        },
        factors: factorsOf("0.33333333"),
        expired: new Set(),
      }),
    ).toBe(300);
  });

  it("converts back to the recorded basis as a whole count", () => {
    const rebased = rebaseByFactor(
      300,
      { value: new Decimal("0.33333333"), relativeError: new Decimal("0.000000015") },
      "backward",
    );
    expect(rebased.quantity.toString()).toBe("100");
    expect(rebased.price("10").eq(30)).toBe(true);
  });
});

describe("the legs on today's basis (#505, #564)", () => {
  it("shows today's quantity beside the entry price on the same basis", () => {
    const [leg] = legsToday(100, "30.00", factorsOf("0.33333333")).legs;
    expect(leg?.quantity).toBe(300);
    expect(new Decimal(leg?.entryPrice ?? "0").eq(10)).toBe(true);
  });

  it("floors a real fraction", () => {
    expect(legsToday(105, "11.00", factorsOf("0.90909091")).legs[0]?.quantity).toBe(115);
  });

  it("has no leg left under one unit", () => {
    expect(legsToday(5, "1.00", factorsOf("10")).legs).toEqual([]);
  });

  it("shows the pre-event pair before the ex-date's open, as the engine does", async () => {
    const before = instantSchema.parse("2026-10-01T12:00:00.000Z");
    const factors = factorsOf("0.33333333", TODAY);
    const visible = factorsVisibleAt(new Map([[PETR4, factors]]), before).get(PETR4) ?? [];
    const state = legsToday(100, "30.00", visible);
    const session = (date: string) => ({
      date: sessionDateSchema.parse(date),
      open: instantSchema.parse(`${date}T13:00:00.000Z`),
      close: instantSchema.parse(`${date}T21:00:00.000Z`),
    });
    const valued = await engine.markToMarket({
      view: {
        calendar: [session("2026-09-30"), session(TODAY)],
        candles: [],
        corporateActions: factors,
        optionSeries: [],
        optionPrices: [],
        quotes: [
          {
            ticker: PETR4,
            asOf: before,
            last: decimalStringSchema.parse("30"),
            bid: null,
            ask: null,
          },
        ],
        macro: [],
        dividendYields: [],
        impliedVolatilityIndex: [],
      },
      at: before,
      positions: [],
      operations: [toEngineOperation("op", { ...state, basisAt: OPENED })],
      cash: centavosSchema.parse(0),
    });
    expect(state.legs[0]?.quantity).toBe(100);
    expect(valued.ok && valued.value.operations[0]?.pricing.legs[0]?.leg.quantity).toBe(100);
  });

  // Parity with the engine for a whole result: the web rolls the legs and the engine, with
  // nothing left to rebase, must count and value what the engine alone would.
  it("hands the engine legs that value the same as its own rebase, for any whole result", async () => {
    const at = instantSchema.parse("2026-10-01T21:00:00.000Z");
    const view = (factors: CorporateActionFactor[]): MarketView => ({
      calendar: [
        {
          date: TODAY,
          open: instantSchema.parse("2026-10-01T13:00:00.000Z"),
          close: at,
        },
      ],
      candles: [],
      corporateActions: factors,
      optionSeries: [],
      optionPrices: [],
      quotes: [
        {
          ticker: PETR4,
          asOf: at,
          last: decimalStringSchema.parse("1000"),
          bid: null,
          ask: null,
        },
      ],
      macro: [],
      dividendYields: [],
      impliedVolatilityIndex: [],
    });
    const ratios = fc.array(fc.constantFrom("0.5", "0.33333333", "0.25", "0.2", "0.1"), {
      minLength: 1,
      maxLength: 2,
    });
    await fc.assert(
      fc.asyncProperty(ratios, fc.integer({ min: 100, max: 1_000 }), async (values, quantity) => {
        const factors = values.flatMap((value, index) =>
          factorsOf(value, sessionDateSchema.parse(`2026-09-1${String(index)}`)),
        );
        const state = legsToday(quantity, "10", factors);
        const nominal = {
          ...state,
          basisAt: OPENED,
          legs: stockState(quantity, "10").legs,
        };
        const valued = await engine.markToMarket({
          view: view(factors),
          at,
          positions: [],
          operations: [toEngineOperation("rolled", state), toEngineOperation("nominal", nominal)],
          cash: centavosSchema.parse(0),
        });
        if (!valued.ok) throw new Error(valued.error.code);
        const byId = new Map(valued.value.operations.map((entry) => [entry.operation.id, entry]));
        const rolled = byId.get("rolled");
        const alone = byId.get("nominal");
        expect(rolled?.pricing.legs[0]?.leg.quantity).toBe(alone?.pricing.legs[0]?.leg.quantity);
        const difference = Math.abs((rolled?.unrealizedPnl ?? 0) - (alone?.unrealizedPnl ?? 0));
        expect(difference).toBeLessThanOrEqual(1);
      }),
      { numRuns: 200 },
    );
  });
});
