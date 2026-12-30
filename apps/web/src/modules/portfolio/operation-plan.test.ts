import { describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
  type DecimalString,
  type Quantity,
  type SessionDate,
} from "@fetha/contracts";
import type { OperationLeg } from "@fetha/engine";

import type { LedgerFill } from "./bookkeeping";
import {
  heldExpiry,
  planOperation,
  type OperationState,
  type SeriesByHolding,
} from "./operation-plan";

const EXPIRY = "2026-10-16" as SessionDate;

function leg(role: OperationLeg["role"], ticker: string): OperationLeg {
  return {
    role,
    side: "buy",
    ticker: ticker,
    quantity: 100 as Quantity,
    entryPrice: "30" as DecimalString,
  };
}

function state(legs: OperationLeg[]): OperationState {
  return {
    underlying: "PETR4",
    expiry: EXPIRY,
    openedAt: "2026-09-01",
    basisAt: "2026-09-01",
    status: "open",
    closedAt: null,
    legs,
  };
}

describe("heldExpiry", () => {
  it("is the shared expiry while an option leg is still open", () => {
    expect(heldExpiry(state([leg("stock", "PETR4"), leg("call", "PETRJ320")]))).toBe(EXPIRY);
  });

  it("is null for the stock left after every option leg closed (#259)", () => {
    expect(heldExpiry(state([leg("stock", "PETR4")]))).toBeNull();
  });
});

describe("planOperation across a corporate action it cannot apply (#529)", () => {
  const underlying = tickerSchema.parse("PETR4");
  const expiry = sessionDateSchema.parse(EXPIRY);
  const series: SeriesByHolding = new Map(
    ["PETRJ300", "PETRJ320"].map((ticker) => [
      `${ticker}|${expiry}`,
      { underlying, right: "call", strike: decimalStringSchema.parse("30"), expiry },
    ]),
  );
  const planAcross = (factor: string, fills: LedgerFill[]) =>
    planOperation(
      fills,
      series,
      new Map([
        [
          underlying,
          [
            {
              ticker: underlying,
              exDate: sessionDateSchema.parse("2026-09-15"),
              factor: decimalStringSchema.parse(factor),
              asOf: instantSchema.parse("2026-09-15T13:00:00.000Z"),
            },
          ],
        ],
      ]),
    );
  const fill = (
    ticker: string,
    side: "buy" | "sell",
    quantity: number,
    session: string,
  ): LedgerFill => ({
    ticker: tickerSchema.parse(ticker),
    assetClass: "option",
    side,
    quantity,
    price: decimalStringSchema.parse("1"),
    session: sessionDateSchema.parse(session),
    seq: 1,
    expiry,
    costsCentavos: 0,
  });

  it("stays open when the recorded quantities net to zero across the ex-date", () => {
    const plan = planAcross("0", [
      fill("PETRJ300", "buy", 100, "2026-09-01"),
      fill("PETRJ300", "sell", 100, "2026-10-01"),
    ]);
    expect(plan.ok && plan.state).toMatchObject({
      status: "open",
      closedAt: null,
      legs: [],
      corporateActionNormalizationSkipped: true,
    });
  });

  it("is closed when every leg is flat on each side of the ex-date, whatever the factor", () => {
    const plan = planAcross("0", [
      fill("PETRJ300", "buy", 100, "2026-09-01"),
      fill("PETRJ300", "sell", 100, "2026-09-02"),
      fill("PETRJ320", "buy", 100, "2026-09-16"),
      fill("PETRJ320", "sell", 100, "2026-10-01"),
    ]);
    expect(plan.ok && plan.state).toMatchObject({
      status: "closed",
      closedAt: "2026-10-01",
      corporateActionNormalizationSkipped: false,
    });
  });

  it("is closed when an exact split lets the close be rebased", () => {
    const plan = planAcross("0.5", [
      fill("PETRJ300", "buy", 100, "2026-09-01"),
      fill("PETRJ300", "sell", 200, "2026-10-01"),
    ]);
    expect(plan.ok && plan.state).toMatchObject({
      status: "closed",
      corporateActionNormalizationSkipped: false,
    });
  });
});

describe("planOperation on today's basis (#564)", () => {
  const underlying = tickerSchema.parse("PETR4");
  const day = (date: string) => sessionDateSchema.parse(date);
  const factor = (value: string, exDate = "2026-09-15") => ({
    ticker: underlying,
    exDate: day(exDate),
    factor: decimalStringSchema.parse(value),
    asOf: instantSchema.parse(`${exDate}T13:00:00.000Z`),
  });
  const actions = (...factors: ReturnType<typeof factor>[]) => new Map([[underlying, factors]]);
  let seq = 0;
  const stock = (side: "buy" | "sell", quantity: number, session: string): LedgerFill => ({
    ticker: underlying,
    assetClass: "stock",
    side,
    quantity,
    price: decimalStringSchema.parse("30"),
    session: day(session),
    seq: (seq += 1),
    expiry: null,
    costsCentavos: 0,
  });
  const stateOf = (plan: ReturnType<typeof planOperation>) => {
    if (!plan.ok) throw new Error(plan.reason);
    return plan.state;
  };

  it("keeps the opening as the basis while no event has happened", () => {
    const state = stateOf(
      planOperation([stock("buy", 100, "2026-09-01")], new Map(), actions(factor("0.5"))),
    );
    expect(state).toMatchObject({ openedAt: "2026-09-01", basisAt: "2026-09-01" });
    expect(state.legs[0]?.quantity).toBe(100);
  });

  it("rolls the legs through `asOf` and names the event the basis comes from", () => {
    const state = stateOf(
      planOperation(
        [stock("buy", 100, "2026-09-01")],
        new Map(),
        actions(factor("0.33333333")),
        day("2026-10-04"),
      ),
    );
    expect(state).toMatchObject({
      openedAt: "2026-09-01",
      basisAt: "2026-09-15",
      status: "open",
    });
    expect(state.legs).toEqual([
      { role: "stock", side: "buy", ticker: "PETR4", quantity: 300, entryPrice: "10.000000" },
    ]);
  });

  it("nets a partial sale after a split", () => {
    const state = stateOf(
      planOperation(
        [stock("buy", 100, "2026-09-01"), stock("sell", 100, "2026-09-16")],
        new Map(),
        actions(factor("0.33333333")),
      ),
    );
    expect(state).toMatchObject({ status: "open", corporateActionNormalizationSkipped: false });
    expect(state.legs[0]?.quantity).toBe(200);
  });

  it("stays open with no legs when a later event dissolves what the fills left", () => {
    const state = stateOf(
      planOperation(
        [stock("buy", 5, "2026-09-01")],
        new Map(),
        actions(factor("10")),
        day("2026-10-01"),
      ),
    );
    expect(state).toMatchObject({
      status: "open",
      closedAt: null,
      legs: [],
      basisAt: "2026-09-15",
      corporateActionNormalizationSkipped: false,
    });
  });

  it("is as recorded, on the opening's basis, when the event cannot be applied", () => {
    const fills = [stock("buy", 100, "2026-09-01")];
    const state = stateOf(planOperation(fills, new Map(), actions(factor("0")), day("2026-10-01")));
    expect(state).toMatchObject({
      basisAt: "2026-09-01",
      status: "open",
      corporateActionNormalizationSkipped: true,
    });
    expect(state.legs[0]?.quantity).toBe(100);
  });
});
