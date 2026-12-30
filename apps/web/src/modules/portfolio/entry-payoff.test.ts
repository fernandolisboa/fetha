import { describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";

import type { MarketView, Operation } from "@fetha/engine";

import type { LedgerFill } from "./bookkeeping";
import { planOperation, toEngineOperation, type SeriesByHolding } from "./operation-plan";

import { adjustedSinceOpening, entryPayoff } from "./entry-payoff";

const operation = {
  underlying: tickerSchema.parse("PETR4"),
  openedAt: sessionDateSchema.parse("2026-10-01"),
};
const today = sessionDateSchema.parse("2026-10-20");

function factor(ticker: string, exDate: string) {
  return {
    ticker: tickerSchema.parse(ticker),
    exDate: sessionDateSchema.parse(exDate),
    asOf: instantSchema.parse("2026-10-20T21:00:00.000Z"),
    factor: decimalStringSchema.parse("2"),
  };
}

describe("adjustedSinceOpening", () => {
  it("is false with no factor on the underlying after the opening", () => {
    expect(adjustedSinceOpening({ corporateActions: [] }, operation, today)).toBe(false);
    expect(
      adjustedSinceOpening(
        { corporateActions: [factor("PETR4", "2026-10-01"), factor("VALE3", "2026-10-10")] },
        operation,
        today,
      ),
    ).toBe(false);
  });

  it("is true for a factor on the underlying after the opening, up to today", () => {
    expect(
      adjustedSinceOpening({ corporateActions: [factor("PETR4", "2026-10-10")] }, operation, today),
    ).toBe(true);
  });

  it("ignores a factor announced for after today", () => {
    expect(
      adjustedSinceOpening({ corporateActions: [factor("PETR4", "2026-11-03")] }, operation, today),
    ).toBe(false);
  });
});

describe("entryPayoff", () => {
  it("draws nothing across a corporate action, before asking the engine", async () => {
    const view = { corporateActions: [factor("PETR4", "2026-10-10")] } as unknown as MarketView;
    const result = await entryPayoff(
      view,
      instantSchema.parse("2026-10-20T21:00:00.000Z"),
      { ...operation, legs: [] } as unknown as Operation,
      today,
      false,
    );
    expect(result).toEqual({ kind: "adjusted" });
  });
});

describe("entryPayoff of an operation rolled across a split (#564)", () => {
  const underlying = tickerSchema.parse("PETR4");
  const call = tickerSchema.parse("PETRJ300");
  const day = (date: string) => sessionDateSchema.parse(date);
  const expiry = day("2026-10-16");
  const exDate = day("2026-10-13");
  const at = instantSchema.parse("2026-10-14T21:00:00.000Z");
  const session = (date: string) => ({
    date: day(date),
    open: instantSchema.parse(`${date}T13:00:00.000Z`),
    close: instantSchema.parse(`${date}T21:00:00.000Z`),
  });

  function rolledCall(relisted: boolean) {
    const fill: LedgerFill = {
      ticker: call,
      assetClass: "option",
      side: "buy",
      quantity: 100,
      price: decimalStringSchema.parse("1.50"),
      session: day("2026-10-01"),
      seq: 1,
      expiry,
      costsCentavos: 0,
    };
    const series: SeriesByHolding = new Map([
      [
        `${call}|${expiry}`,
        { underlying, right: "call", strike: decimalStringSchema.parse("30"), expiry },
      ],
    ]);
    const split = {
      ticker: underlying,
      exDate,
      factor: decimalStringSchema.parse("0.33333333"),
      asOf: instantSchema.parse(`${exDate}T13:00:00.000Z`),
    };
    const plan = planOperation([fill], series, new Map([[underlying, [split]]]), day("2026-10-14"));
    if (!plan.ok) throw new Error(plan.reason);
    const view: MarketView = {
      calendar: ["2026-10-01", "2026-10-13", "2026-10-14", "2026-10-16"].map(session),
      candles: [
        {
          ticker: underlying,
          timeframe: "D1",
          session: day("2026-10-14"),
          asOf: at,
          open: decimalStringSchema.parse("10"),
          high: decimalStringSchema.parse("10"),
          low: decimalStringSchema.parse("10"),
          close: decimalStringSchema.parse("10"),
          tradedQuantity: 1000,
        },
      ],
      corporateActions: [split],
      optionSeries: [
        {
          ticker: call,
          underlying,
          right: "call",
          strike: decimalStringSchema.parse("30"),
          expiry,
          style: "european",
          asOf: instantSchema.parse("2026-10-01T13:00:00.000Z"),
        },
        ...(relisted
          ? [
              {
                ticker: call,
                underlying,
                right: "call" as const,
                strike: decimalStringSchema.parse("10"),
                expiry,
                style: "european" as const,
                asOf: instantSchema.parse(`${exDate}T21:00:00.000Z`),
              },
            ]
          : []),
      ],
      optionPrices: [],
      quotes: [],
      macro: [],
      dividendYields: [],
      impliedVolatilityIndex: [],
    };

    return { view, state: plan.state };
  }

  it("prices strike, premium and quantity on the same basis after a 3-for-1", async () => {
    const { view, state } = rolledCall(true);

    const result = await entryPayoff(
      view,
      at,
      toEngineOperation("op", state),
      day("2026-10-14"),
      true,
    );

    expect(state.legs).toMatchObject([{ quantity: 300, entryPrice: "0.500000" }]);
    // 300 calls struck at 10 bought for 0,50: R$ 150,00 at risk, even at 10,50.
    expect(result).toMatchObject({
      kind: "priced",
      pricing: { maxLoss: 15_000, breakEvens: [expect.stringMatching(/^10\.50*$/)] },
    });
  });

  it("draws nothing while no listing confirms the strike is on the legs' basis", async () => {
    const { view, state } = rolledCall(false);
    const operation = toEngineOperation("op", state);

    expect(await entryPayoff(view, at, operation, day("2026-10-14"), true)).toEqual({
      kind: "adjusted",
    });
    expect(await entryPayoff(view, at, operation, day("2026-10-14"), false)).toMatchObject({
      kind: "priced",
    });
  });
});
