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
    const plan = planAcross("0.90909091", [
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

  it("is closed when every leg is flat on each side of the ex-date", () => {
    const plan = planAcross("0.90909091", [
      fill("PETRJ300", "buy", 100, "2026-09-01"),
      fill("PETRJ300", "sell", 100, "2026-09-02"),
      fill("PETRJ320", "buy", 100, "2026-09-16"),
      fill("PETRJ320", "sell", 100, "2026-10-01"),
    ]);
    expect(plan.ok && plan.state).toMatchObject({
      status: "closed",
      closedAt: "2026-10-01",
      corporateActionNormalizationSkipped: true,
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
