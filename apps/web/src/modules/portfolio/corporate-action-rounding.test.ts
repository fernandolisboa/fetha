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

import { holdingsFromFills, type LedgerFill } from "./bookkeeping";
import {
  factorsVisibleAt,
  normalizeFillsForHoldingsBasis,
  rebaseByFactor,
} from "./corporate-action-basis";
import { coveringShares } from "./covering-shares";
import { legsOnTodaysBasis } from "./operation-legs";
import { planOperation, type OperationState } from "./operation-plan";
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
  const { fills, skippedHoldingKeys } = normalizeFillsForHoldingsBasis(
    [stockFill("buy", quantity, price)],
    TODAY,
    () => PETR4,
    new Map([[PETR4, factorsOf(factor)]]),
  );
  return { holding: holdingsFromFills(fills)[0], skipped: skippedHoldingKeys.size > 0 };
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

  it("still refuses a real fraction", () => {
    expect(holdingAfter("0.90909091", 105, "11.00").skipped).toBe(true);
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
    const closing = closingQuantities(OPENED, TODAY, factorsOf("0.90909091"), [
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
    ]);
    expect(closing?.get(PETR4)).toBe(110);
  });

  it("locks 300 covering shares, not 301", () => {
    const factors = factorsOf("0.33333333");
    const fills = [
      stockFill("buy", 100, "30.00"),
      { ...stockFill("sell", 100, "1"), assetClass: "option" as const, expiry: TODAY },
    ];
    expect(
      coveringShares({
        operation: { openedAt: OPENED, status: "open" },
        fills,
        state: {
          ...stockState(100, "30.00"),
          underlying: PETR4,
          status: "open",
          closedAt: null,
          legs: [
            ...stockState(100, "30.00").legs,
            ...stockState(100, "1", "call").legs.map((leg) => ({ ...leg, side: "sell" as const })),
          ],
        },
        asOf: TODAY,
        factors,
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

describe("legsOnTodaysBasis (#505)", () => {
  it("shows today's quantity beside the entry price on the same basis", () => {
    const [leg] = legsOnTodaysBasis(stockState(100, "30.00"), factorsOf("0.33333333"), TODAY);
    expect(leg?.quantity).toBe(300);
    expect(new Decimal(leg?.entryPrice ?? "0").eq(10)).toBe(true);
  });

  it("floors a real fraction", () => {
    const [leg] = legsOnTodaysBasis(stockState(105, "11.00"), factorsOf("0.90909091"), TODAY);
    expect(leg?.quantity).toBe(115);
  });

  it("keeps the recorded pair of a leg under one unit", () => {
    const state = stockState(5, "1.00");
    expect(legsOnTodaysBasis(state, factorsOf("10"), TODAY)).toEqual(state.legs);
  });

  it("shows the legs as recorded when the fills could not be put on one basis", () => {
    const state = { ...stockState(100, "30.00"), corporateActionNormalizationSkipped: true };
    expect(legsOnTodaysBasis(state, factorsOf("0.33333333"), TODAY)).toEqual(state.legs);
  });

  it("leaves an option leg alone for an event after its expiry", () => {
    const state = stockState(100, "2.00", "call");
    expect(legsOnTodaysBasis(state, factorsOf("0.5"), TODAY)).toEqual(state.legs);
  });

  it("shows the pre-event pair before the ex-date's open, as the engine does", async () => {
    const before = instantSchema.parse("2026-10-01T12:00:00.000Z");
    const factors = factorsOf("0.33333333", TODAY);
    const state = stockState(100, "30.00");
    const visible = factorsVisibleAt(new Map([[PETR4, factors]]), before).get(PETR4) ?? [];
    const [leg] = legsOnTodaysBasis(state, visible, TODAY);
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
      operations: [
        {
          id: "op",
          underlying: PETR4,
          legs: state.legs,
          expiry: null,
          openedAt: OPENED,
          strategyVersionId: null,
          rolledFrom: null,
        },
      ],
      cash: centavosSchema.parse(0),
    });
    expect(leg?.quantity).toBe(100);
    expect(valued.ok && valued.value.operations[0]?.pricing.legs[0]?.leg.quantity).toBe(100);
  });

  it("counts and costs what the engine does, for any stored factors and quantity", async () => {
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
    const ratio = fc
      .record({ n: fc.integer({ min: 1, max: 40 }), m: fc.integer({ min: 1, max: 40 }) })
      .map(({ n, m }) => new Decimal(m).div(n).toFixed(8));
    await fc.assert(
      fc.asyncProperty(
        fc.array(ratio, { minLength: 1, maxLength: 2 }),
        fc.integer({ min: 100, max: 10_000 }),
        async (ratios, quantity) => {
          const factors = ratios.flatMap((value, index) =>
            factorsOf(value, sessionDateSchema.parse(`2026-09-1${String(index)}`)),
          );
          // Under one unit (the engine drops the leg) or above the `Quantity` bound, the screens
          // keep the recorded pair.
          const count = ratios.reduce((total, ratio) => total / Number(ratio), quantity);
          fc.pre(count >= 2 && count <= 900_000);
          const state = stockState(quantity, "10");
          const [leg] = legsOnTodaysBasis(state, factors, TODAY);
          const valued = await engine.markToMarket({
            view: view(factors),
            at,
            positions: [],
            operations: [
              {
                id: "op",
                underlying: PETR4,
                legs: state.legs,
                expiry: null,
                openedAt: OPENED,
                strategyVersionId: null,
                rolledFrom: null,
              },
            ],
            cash: centavosSchema.parse(0),
          });
          if (!valued.ok) throw new Error(valued.error.code);
          const [operation] = valued.value.operations;
          expect(leg?.quantity).toBe(operation?.pricing.legs[0]?.leg.quantity);
          // The recorded cost is 10 × quantity; the web's entry price gives the unfloored count
          // the engine values at 1000, so a different price or snap moves the P&L.
          const units = new Decimal(10).mul(quantity).div(leg?.entryPrice ?? "1");
          const pnl = units.mul(1000).sub(new Decimal(10).mul(quantity)).mul(100);
          const difference = pnl.sub(operation?.unrealizedPnl ?? 0).abs();
          // The web rounds its entry price to 8 decimals; the P&L itself to the centavo.
          const entryRounding = new Decimal("0.000000005").div(leg?.entryPrice ?? "1");
          expect(difference.lte(units.mul(100_000).mul(entryRounding).mul("1.01").add(1))).toBe(
            true,
          );
        },
      ),
      { numRuns: 300 },
    );
  });
});
