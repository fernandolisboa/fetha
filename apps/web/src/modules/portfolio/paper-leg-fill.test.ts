import { describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";
import type { LegValuation } from "@fetha/engine";

import { fillPaperLegs, type PaperLeg } from "./paper-leg-fill";

const decimal = (value: string) => decimalStringSchema.parse(value);

const stock: PaperLeg = {
  role: "stock",
  side: "buy",
  ticker: tickerSchema.parse("PETR4"),
  quantity: quantitySchema.parse(100),
};
const call: PaperLeg = {
  role: "call",
  side: "sell",
  ticker: tickerSchema.parse("PETRL320"),
  quantity: quantitySchema.parse(100),
};

function valuation(
  leg: PaperLeg,
  price: string | null,
  staleSession: string | null = null,
): LegValuation {
  return {
    leg: { role: leg.role, side: leg.side, ticker: leg.ticker, quantity: leg.quantity },
    price: price === null ? null : decimal(price),
    priceSource: price === null ? null : "close",
    stale: staleSession ? { session: sessionDateSchema.parse(staleSession) } : null,
    fairValue: null,
    impliedVolatility: null,
    volatilitySource: null,
    greeks: null,
    timeToExpiryYears: null,
    notes: [],
  };
}

describe("fillPaperLegs (docs/adr/0085 'Paper fills')", () => {
  it("fills every leg at its current reference close, an option slipped against its side", () => {
    expect(
      fillPaperLegs([stock, call], [valuation(stock, "30.00"), valuation(call, "12.00")], []),
    ).toEqual({
      ok: true,
      prices: [
        { ticker: "PETR4", side: "buy", quantity: 100, price: "30.00", costsCentavos: 90 },
        { ticker: "PETRL320", side: "sell", quantity: 100, price: "11.99", costsCentavos: 260 },
      ],
      limitBreaches: [],
    });
  });

  it("asks for the price of a leg whose close is carried from an earlier session or missing", () => {
    expect(
      fillPaperLegs(
        [stock, call],
        [valuation(stock, "30.00"), valuation(call, "1.50", "2026-11-27")],
        [],
      ),
    ).toEqual({ ok: false, reason: "price_required", missing: [1] });
    expect(
      fillPaperLegs([stock, call], [valuation(stock, "30.00"), valuation(call, null)], []),
    ).toEqual({ ok: false, reason: "price_required", missing: [1] });
  });

  it("fills a stale leg at the user's own price, with the cost model's costs at that price", () => {
    const typed: PaperLeg = { ...call, price: decimal("1.40") };
    expect(
      fillPaperLegs(
        [stock, typed],
        [valuation(stock, "30.00"), valuation(call, "1.50", "2026-11-27")],
        [],
      ),
    ).toEqual({
      ok: true,
      prices: [
        { ticker: "PETR4", side: "buy", quantity: 100, price: "30.00", costsCentavos: 90 },
        { ticker: "PETRL320", side: "sell", quantity: 100, price: "1.40", costsCentavos: 118 },
      ],
      limitBreaches: [],
    });
  });
});
