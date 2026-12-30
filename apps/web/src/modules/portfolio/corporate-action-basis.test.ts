import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { holdingsFromFills, type LedgerFill } from "./bookkeeping";
import {
  factorsVisibleAt,
  netsToZeroOnEachBasis,
  rollHoldings,
  splitFactorProduct,
  unpaidFractions,
} from "./corporate-action-basis";

let seq = 0;
function fill(overrides: Partial<LedgerFill>): LedgerFill {
  seq += 1;
  return {
    ticker: "PETR4",
    assetClass: "stock",
    side: "buy",
    quantity: 100,
    price: "10" as DecimalString,
    session: "2026-09-01",
    seq,
    expiry: null,
    costsCentavos: 0,
    ...overrides,
  };
}

function split(exDate: string, factor: string): CorporateActionFactor {
  return {
    ticker: "PETR4",
    exDate: exDate,
    asOf: `${exDate}T13:00:00.000Z` as never,
    factor: factor as DecimalString,
  };
}

describe("splitFactorProduct", () => {
  it("is 1 with no factors in the window", () => {
    const result = splitFactorProduct([], "2026-09-01", "2026-09-10");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.toString()).toBe("1");
  });

  it("excludes a factor ex-dated at or before openedAt", () => {
    const result = splitFactorProduct([split("2026-09-01", "0.5")], "2026-09-01", "2026-09-10");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.toString()).toBe("1");
  });

  it("includes a factor ex-dated after openedAt and at or before through", () => {
    const result = splitFactorProduct([split("2026-09-05", "0.5")], "2026-09-01", "2026-09-10");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.toString()).toBe("0.5");
  });

  it("rejects a non-positive factor", () => {
    const result = splitFactorProduct([split("2026-09-05", "0")], "2026-09-01", "2026-09-10");
    expect(result.ok).toBe(false);
  });
});

function roll(
  fills: readonly LedgerFill[],
  through: string,
  factors: readonly CorporateActionFactor[],
) {
  return rollHoldings(fills, through, () => factors);
}

const position = (quantity: number, averageCost: string) => ({
  ticker: "PETR4",
  quantity,
  averageCost,
});

const positions = (result: ReturnType<typeof rollHoldings>) =>
  result.holdings.map((holding) => holding.position);

const at = (session: string, quantity: number, price = "10", side: "buy" | "sell" = "buy") =>
  fill({ session: session, quantity, price: price as DecimalString, side });

const TEN_PERCENT = "0.90909091";
const ITUB_BONUS = "0.97087379";

describe("rollHoldings (#564)", () => {
  it("applies a bonus to the holding, not to each purchase", () => {
    const result = roll([at("2026-09-01", 45), at("2026-09-02", 55)], "2026-10-01", [
      split("2026-09-10", TEN_PERCENT),
    ]);
    expect(positions(result)).toEqual([position(110, "9.090909")]);
    expect(result.fractions).toEqual([]);
    expect(result.refused.size).toBe(0);
  });

  it("delivers whole shares and reports the fraction", () => {
    const result = roll([at("2026-09-01", 50)], "2026-10-01", [split("2026-09-10", ITUB_BONUS)]);
    expect(positions(result)).toEqual([position(51, "9.708738")]);
    expect(result.fractions).toEqual([{ ticker: "PETR4", exDate: "2026-09-10", fraction: "0.5" }]);
  });

  it("floors at each ex-date, not once for all of them", () => {
    const factors = [split("2026-09-10", TEN_PERCENT), split("2026-09-20", ITUB_BONUS)];
    const result = roll([at("2026-09-01", 48)], "2026-10-01", factors);
    expect(result.holdings[0]?.position.quantity).toBe(53);
    expect(result.fractions.map((entry) => entry.fraction)).toEqual(["0.8", "0.56"]);
  });

  it("multiplies the factors of one ex-date before flooring", () => {
    const factors = [split("2026-09-10", TEN_PERCENT), split("2026-09-10", ITUB_BONUS)];
    const result = roll([at("2026-09-01", 48)], "2026-10-01", factors);
    expect(result.holdings[0]?.position.quantity).toBe(54);
  });

  it("nets purchases made on both sides of the event, the ex-date's own on the new basis", () => {
    const result = roll([at("2026-09-01", 100, "30"), at("2026-09-10", 100, "15")], "2026-10-01", [
      split("2026-09-10", "0.5"),
    ]);
    expect(positions(result)).toEqual([position(300, "15.000000")]);
  });

  it("nets a sale after a split against the adjusted holding", () => {
    const result = roll(
      [at("2026-09-01", 100, "30"), at("2026-09-15", 100, "12", "sell")],
      "2026-09-15",
      [split("2026-09-10", "0.33333333")],
    );
    expect(positions(result)).toEqual([position(200, "10.000000")]);
  });

  it("floors a short holding toward zero and reports no fraction for it", () => {
    const result = roll([at("2026-09-01", 50, "10", "sell")], "2026-10-01", [
      split("2026-09-10", ITUB_BONUS),
    ]);
    expect(result.holdings[0]?.position.quantity).toBe(-51);
    expect(result.fractions).toEqual([]);
  });

  it("stops an option at its own expiry and reports no fraction for it", () => {
    const option = fill({
      ticker: "PETRJ320",
      assetClass: "option",
      expiry: "2026-10-10",
      quantity: 105,
    });
    const factors = [split("2026-09-15", TEN_PERCENT), split("2026-11-01", "0.5")];
    const result = roll([option], "2026-12-01", factors);
    expect(result.holdings[0]?.position.quantity).toBe(115);
    expect(result.fractions).toEqual([]);
  });

  it("leaves nothing of a holding that dissolves under one unit, but its fraction", () => {
    const result = roll([at("2026-09-01", 5)], "2026-10-01", [split("2026-09-10", "10")]);
    expect(result.holdings).toEqual([]);
    expect(result.fractions).toEqual([{ ticker: "PETR4", exDate: "2026-09-10", fraction: "0.5" }]);
  });

  it("does not apply an event ex-dated before the holding opened", () => {
    const result = roll([at("2026-09-10", 50)], "2026-10-01", [split("2026-09-10", ITUB_BONUS)]);
    expect(positions(result)).toEqual([position(50, "10.000000")]);
  });

  it("applies no event after `through`, and still nets the later fills", () => {
    const result = roll([at("2026-09-01", 100), at("2026-09-12", 100)], "2026-09-05", [
      split("2026-09-20", "0.5"),
    ]);
    expect(result.holdings[0]?.position.quantity).toBe(200);
  });

  it.each(["0", "-1", "0.000000001"])(
    "nets a holding as recorded when the factor %s cannot be applied",
    (factor) => {
      const fills = [at("2026-09-01", 100), at("2026-09-15", 1)];
      const result = roll(fills, "2026-10-01", [split("2026-09-10", factor)]);
      expect(result.holdings).toEqual(holdingsFromFills(fills));
      expect(result.refused).toEqual(new Set(["PETR4|"]));
      expect(result.fractions).toEqual([]);
    },
  );

  it.each([
    { factor: "3", quantities: [3, 6, 15, 39] },
    { factor: "7", quantities: [7, 14, 35, 91, 700] },
    { factor: "9", quantities: [9, 18, 45, 117] },
  ])("is exact for a 1-for-$factor grouping", ({ factor, quantities }) => {
    for (const quantity of quantities) {
      const result = roll([at("2026-09-01", quantity)], "2026-10-01", [
        split("2026-09-10", factor),
      ]);
      expect(result.holdings[0]?.position.quantity).toBe(quantity / Number(factor));
    }
  });

  const ratio = fc
    .record({ n: fc.integer({ min: 1, max: 40 }), m: fc.integer({ min: 1, max: 40 }) })
    .map(({ n, m }) => new Decimal(m).div(n).toFixed(8));
  const quantity = fc.integer({ min: 1, max: 5000 });

  it("gives the same quantity however the purchase was split into fills", () => {
    fc.assert(
      fc.property(fc.array(quantity, { minLength: 1, maxLength: 6 }), ratio, (parts, factor) => {
        const factors = [split("2026-09-10", factor)];
        const total = parts.reduce((sum, part) => sum + part, 0);
        const inParts = roll(
          parts.map((part) => at("2026-09-01", part)),
          "2026-10-01",
          factors,
        );
        const inOne = roll([at("2026-09-01", total)], "2026-10-01", factors);
        expect(positions(inParts)).toEqual(positions(inOne));
        expect(inParts.fractions).toEqual(inOne.fractions);
      }),
    );
  });

  it("conserves the cost between whole shares and the fraction, and keeps less than one out", () => {
    fc.assert(
      fc.property(quantity, ratio, (bought, factor) => {
        const result = roll([at("2026-09-01", bought, "10")], "2026-10-01", [
          split("2026-09-10", factor),
        ]);
        const exact = new Decimal(bought).div(factor);
        if (result.refused.size > 0) {
          const distance = exact.sub(exact.toDecimalPlaces(0)).abs();
          expect(distance.gt("0.005")).toBe(true);
          expect(distance.lte(exact.mul(new Decimal("0.000000005").div(factor)))).toBe(true);
          return;
        }
        const whole = result.holdings[0]?.position.quantity ?? 0;
        expect(exact.sub(whole).gt("-0.006")).toBe(true);
        expect(exact.sub(whole).lt("1.000001")).toBe(true);
        const average = new Decimal(result.holdings[0]?.position.averageCost ?? "0");
        const rest = new Decimal(result.fractions[0]?.fraction ?? "0");
        if (whole === 0) return;
        const cost = average.mul(rest.add(whole));
        const tolerance = average.mul("0.006").add(new Decimal(whole).mul("0.000001"));
        expect(cost.sub(new Decimal(bought).mul(10)).abs().lte(tolerance)).toBe(true);
      }),
      { examples: [[755, "0.02564103"]] },
    );
  });

  it("is `holdingsFromFills` when every ex-date is after `through`", () => {
    const fills = fc.array(
      fc.record({
        quantity,
        side: fc.constantFrom("buy" as const, "sell" as const),
        day: fc.integer({ min: 1, max: 9 }),
      }),
      { minLength: 1, maxLength: 8 },
    );
    fc.assert(
      fc.property(fills, ratio, (rows, factor) => {
        const recorded = rows.map((row) =>
          at(`2026-09-0${String(row.day)}`, row.quantity, "10", row.side),
        );
        const result = roll(recorded, "2026-09-09", [split("2026-09-10", factor)]);
        expect(result.holdings).toEqual(holdingsFromFills(recorded));
      }),
    );
  });
});

describe("rollHoldings with a count the stored factor cannot tell from whole (#564)", () => {
  it.each([
    { quantity: 50_000, factor: "0.16666667" },
    { quantity: 166_668, factor: "0.33333333" },
  ])("refuses $quantity at $factor instead of flooring it", ({ quantity, factor }) => {
    const recorded = [fill({ quantity })];
    const result = roll(recorded, "2026-09-09", [split("2026-09-05", factor)]);
    expect([...result.refused]).toEqual(["PETR4|"]);
    expect(result.fractions).toEqual([]);
    expect(result.holdings).toEqual(holdingsFromFills(recorded));
  });
});

describe("unpaidFractions (#564)", () => {
  const fraction = (exDate: string, ticker = "ITUB4") => ({
    ticker: ticker as never,
    exDate: exDate,
    fraction: "0.5" as DecimalString,
  });
  const credit = (creditedOn: string, ticker = "ITUB4", kind: "fraction" | "jcp" = "fraction") => ({
    ticker,
    kind,
    creditedOn,
  });

  it("pays the oldest unpaid fraction of the ticker that was ex by the credit", () => {
    const older = fraction("2025-12-26");
    const newer = fraction("2026-06-01");
    expect(unpaidFractions([newer, older], [credit("2026-07-01")])).toEqual([newer]);
    expect(unpaidFractions([older, newer], [credit("2026-01-30"), credit("2026-07-01")])).toEqual(
      [],
    );
  });

  it("is not paid by an earlier credit, another ticker or another kind", () => {
    const owed = fraction("2025-12-26");
    expect(
      unpaidFractions(
        [owed],
        [credit("2025-12-01"), credit("2026-02-01", "PETR4"), credit("2026-02-01", "ITUB4", "jcp")],
      ),
    ).toEqual([owed]);
  });
});

describe("factorsVisibleAt (docs/adr/0092 'Point in time')", () => {
  it("keeps only the factors whose asOf is at or before the instant, per underlying", () => {
    const early = split("2026-09-03", "0.5");
    const late = split("2026-09-08", "0.5");
    const visible = factorsVisibleAt(
      new Map([
        ["PETR4", [early, late]],
        ["VALE3", []],
      ]),
      "2026-09-03T13:00:00.000Z",
    );
    expect(visible.get("PETR4")).toEqual([early]);
    expect(visible.get("VALE3")).toEqual([]);
  });
});

describe("netsToZeroOnEachBasis (#529)", () => {
  const bonus = [split("2026-09-15", "0.90909091")];
  const round = (bought: string, sold: string) => [
    fill({ session: bought }),
    fill({ side: "sell", session: sold }),
  ];

  it("is true for a round trip on one side of the ex-date", () => {
    expect(netsToZeroOnEachBasis(round("2026-09-01", "2026-09-02"), "2026-09-01", bonus)).toBe(
      true,
    );
    expect(netsToZeroOnEachBasis(round("2026-09-15", "2026-09-16"), "2026-09-01", bonus)).toBe(
      true,
    );
  });

  it("is false for equal quantities on two sides of the ex-date", () => {
    expect(netsToZeroOnEachBasis(round("2026-09-01", "2026-09-15"), "2026-09-01", bonus)).toBe(
      false,
    );
  });

  it("never reads the factor, so a corrupt one cannot throw", () => {
    const corrupt = [split("2026-09-15", "not-a-number")];
    expect(netsToZeroOnEachBasis(round("2026-09-01", "2026-09-02"), "2026-09-01", corrupt)).toBe(
      true,
    );
  });
});
