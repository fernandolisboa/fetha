import { describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
  type Centavos,
  type SessionDate,
} from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import type { LedgerFill } from "./bookkeeping";
import { operationResultCentavos, realizedResultOf, type RealizedResult } from "./realized-result";

let seq = 0;

function fill(
  ticker: string,
  side: "buy" | "sell",
  quantity: number,
  price: string,
  extra: Partial<LedgerFill> = {},
): LedgerFill {
  seq += 1;
  return {
    ticker,
    assetClass: "option",
    side,
    quantity,
    price: decimalStringSchema.parse(price),
    session: "2026-09-01",
    seq,
    expiry: "2026-10-16",
    costsCentavos: 0,
    ...extra,
  };
}

const openedAt: SessionDate = "2026-09-01";

const done = (value: number) => ({ kind: "realized", value });

function factorOf(factor: string): CorporateActionFactor[] {
  return [
    {
      ticker: tickerSchema.parse("PETR4"),
      exDate: sessionDateSchema.parse("2026-09-15"),
      factor: decimalStringSchema.parse(factor),
      asOf: instantSchema.parse("2026-09-15T00:00:00.000Z"),
    },
  ];
}

// An option bought before the ex-date and settled worthless after it, at the adjusted count.
function expiredAcross(opened: number, settled: number): LedgerFill[] {
  return [
    fill("PETRJ300", "buy", opened, "2.00"),
    fill("PETRJ300", "sell", settled, "0", { session: "2026-10-16" }),
  ];
}

const stock = { assetClass: "stock", expiry: null } as const;

describe("realizedResultOf", () => {
  it("is the net cash of a closed spread", () => {
    const fills = [
      fill("PETRJ300", "buy", 100, "2.00"),
      fill("PETRJ320", "sell", 100, "0.80"),
      fill("PETRJ300", "sell", 100, "3.00", { session: "2026-10-01" }),
      fill("PETRJ320", "buy", 100, "1.10", { session: "2026-10-01" }),
    ];
    expect(realizedResultOf(fills, openedAt)).toEqual(done(7000));
  });

  it("is the premium lost when the options expired worthless", () => {
    const fills = [
      fill("PETRJ300", "buy", 100, "2.00"),
      fill("PETRJ300", "sell", 100, "0", { session: "2026-10-16" }),
    ];
    expect(realizedResultOf(fills, openedAt)).toEqual(done(-20000));
  });

  it("is unknown when an exercise left shares held", () => {
    const fills = [
      fill("PETRJ300", "buy", 100, "2.00"),
      fill("PETRJ300", "sell", 100, "0", { session: "2026-10-16" }),
      fill("PETR4", "buy", 100, "30.00", {
        session: "2026-10-16",
        assetClass: "stock",
        expiry: null,
      }),
    ];
    expect(realizedResultOf(fills, openedAt)).toEqual({ kind: "shares_remain" });
  });

  it("takes every fill's costs off", () => {
    const fills = [
      fill("PETRJ300", "buy", 100, "2.00", { costsCentavos: 150 }),
      fill("PETRJ300", "sell", 100, "2.50", { session: "2026-10-01", costsCentavos: 175 }),
    ];
    expect(realizedResultOf(fills, openedAt)).toEqual(done(4675));
  });

  it("nets a position closed after a split on the operation's own basis", () => {
    const fills = [
      fill("PETR4", "buy", 100, "30.00", { assetClass: "stock", expiry: null }),
      fill("PETR4", "sell", 200, "16.00", {
        assetClass: "stock",
        expiry: null,
        session: "2026-10-01",
      }),
    ];
    const factors = [
      {
        ticker: "PETR4",
        exDate: "2026-09-15",
        factor: decimalStringSchema.parse("0.5"),
        asOf: "2026-09-15T00:00:00.000Z",
      },
    ];
    expect(realizedResultOf(fills, openedAt, factors as never)).toEqual(done(20000));
  });

  it.each([
    ["a 10% bonus", "0.90909091", 100, 110],
    ["a 5% bonus", "0.95238095", 100, 105],
    ["a 3:1 split", "0.33333333", 100, 300],
    ["a reverse split of 10 with an odd lot", "10", 105, 10],
    ["a 2:1 split", "0.5", 100, 200],
  ])("is the cash of options gone after %s", (_, factor, opened, settled) => {
    const result = realizedResultOf(expiredAcross(opened, settled), openedAt, factorOf(factor));
    expect(result).toEqual(done(-200 * opened));
  });

  it("waits for the shares of an exercised long call", () => {
    const fills = [
      ...expiredAcross(100, 110),
      fill("PETR4", "buy", 110, "27.00", { ...stock, session: "2026-10-16" }),
    ];
    expect(realizedResultOf(fills, openedAt, factorOf("0.90909091"))).toEqual({
      kind: "not_adjusted",
    });
    expect(
      realizedResultOf(
        [
          ...expiredAcross(100, 100),
          fill("PETR4", "buy", 100, "30.00", { ...stock, session: "2026-10-16" }),
        ],
        openedAt,
      ),
    ).toEqual({ kind: "shares_remain" });
  });

  it("waits for the stock of a covered call whose call expired worthless", () => {
    const fills = [
      fill("PETR4", "buy", 100, "30.00", stock),
      fill("PETRJ320", "sell", 100, "0.80"),
      fill("PETRJ320", "buy", 100, "0", { session: "2026-10-16" }),
    ];
    expect(realizedResultOf(fills, openedAt)).toEqual({ kind: "shares_remain" });
  });

  it("says the quantities could not be adjusted for a covered call assigned across a bonus", () => {
    const fills = [
      fill("PETR4", "buy", 100, "30.00", stock),
      fill("PETRJ320", "sell", 100, "0.80"),
      fill("PETRJ320", "buy", 110, "0", { session: "2026-10-16" }),
      fill("PETR4", "sell", 110, "29.00", { ...stock, session: "2026-10-16" }),
    ];
    expect(realizedResultOf(fills, openedAt, factorOf("0.90909091"))).toEqual({
      kind: "not_adjusted",
    });
  });

  it("is not adjusted when a bonus separates stock fills that net to zero as recorded", () => {
    const fills = [
      fill("PETR4", "buy", 100, "30.00", stock),
      fill("PETR4", "sell", 100, "27.27", { ...stock, session: "2026-10-01" }),
    ];
    expect(realizedResultOf(fills, openedAt, factorOf("0.90909091"))).toEqual({
      kind: "not_adjusted",
    });
  });

  it("is the cash of a call exercised and its shares sold the same day after a bonus", () => {
    const fills = [
      ...expiredAcross(100, 110),
      fill("PETR4", "buy", 110, "27.00", { ...stock, session: "2026-10-16" }),
      fill("PETR4", "sell", 110, "29.00", { ...stock, session: "2026-10-16" }),
    ];
    expect(realizedResultOf(fills, openedAt, factorOf("0.90909091"))).toEqual(done(2000));
  });

  it("is the cash of a stock round trip before the ex-date with options settled after it", () => {
    const fills = [
      fill("PETR4", "buy", 100, "30.00", stock),
      fill("PETR4", "sell", 100, "31.00", { ...stock, session: "2026-09-02" }),
      ...expiredAcross(100, 110),
    ];
    expect(realizedResultOf(fills, openedAt, factorOf("0.90909091"))).toEqual(done(-10000));
  });

  it("is unknown without fills", () => {
    expect(realizedResultOf([], openedAt)).toBeNull();
  });
});

describe("operationResultCentavos", () => {
  const row = (status: "open" | "closed", realized: RealizedResult | null) =>
    ({
      operation: { status },
      valuation: { unrealizedPnl: 4000 },
      realized,
    }) as unknown as Parameters<typeof operationResultCentavos>[0];

  it("is the marked result while the operation is open", () => {
    expect(operationResultCentavos(row("open", null))).toBe(4000);
  });

  it("is the realized result once it is closed", () => {
    expect(
      operationResultCentavos(row("closed", { kind: "realized", value: 13000 as Centavos })),
    ).toBe(13000);
  });

  it("is unknown for a closed operation that still holds shares", () => {
    expect(operationResultCentavos(row("closed", { kind: "shares_remain" }))).toBeNull();
  });
});
