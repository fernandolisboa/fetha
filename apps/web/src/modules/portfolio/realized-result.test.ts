import { describe, expect, it } from "vitest";
import { decimalStringSchema, type SessionDate } from "@fetha/contracts";

import type { LedgerFill } from "./bookkeeping";
import { operationResultCentavos, realizedResultCentavos } from "./realized-result";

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

describe("realizedResultCentavos", () => {
  it("is the net cash of a closed spread", () => {
    const fills = [
      fill("PETRJ300", "buy", 100, "2.00"),
      fill("PETRJ320", "sell", 100, "0.80"),
      fill("PETRJ300", "sell", 100, "3.00", { session: "2026-10-01" }),
      fill("PETRJ320", "buy", 100, "1.10", { session: "2026-10-01" }),
    ];
    expect(realizedResultCentavos(fills, openedAt)).toBe(7000);
  });

  it("is the premium lost when the options expired worthless", () => {
    const fills = [
      fill("PETRJ300", "buy", 100, "2.00"),
      fill("PETRJ300", "sell", 100, "0", { session: "2026-10-16" }),
    ];
    expect(realizedResultCentavos(fills, openedAt)).toBe(-20000);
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
    expect(realizedResultCentavos(fills, openedAt)).toBeNull();
  });

  it("takes every fill's costs off", () => {
    const fills = [
      fill("PETRJ300", "buy", 100, "2.00", { costsCentavos: 150 }),
      fill("PETRJ300", "sell", 100, "2.50", { session: "2026-10-01", costsCentavos: 175 }),
    ];
    expect(realizedResultCentavos(fills, openedAt)).toBe(4675);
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
    expect(realizedResultCentavos(fills, openedAt, factors as never)).toBe(20000);
  });

  it("is unknown without fills", () => {
    expect(realizedResultCentavos([], openedAt)).toBeNull();
  });
});

describe("operationResultCentavos", () => {
  const row = (status: "open" | "closed", realized: number | null) =>
    ({
      operation: { status },
      valuation: { unrealizedPnl: 4000 },
      realized,
    }) as unknown as Parameters<typeof operationResultCentavos>[0];

  it("is the marked result while the operation is open", () => {
    expect(operationResultCentavos(row("open", null))).toBe(4000);
  });

  it("is the realized result once it is closed", () => {
    expect(operationResultCentavos(row("closed", 13000))).toBe(13000);
  });

  it("is unknown for a closed operation that still holds shares", () => {
    expect(operationResultCentavos(row("closed", null))).toBeNull();
  });
});
