import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { Decimal } from "decimal.js";
import {
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
  type SessionDate,
} from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { holdingKey, type LedgerFill } from "./bookkeeping";
import { rollHoldings } from "./corporate-action-basis";
import { coveringShares } from "./covering-shares";
import { planOperation, type OperationState, type SeriesByHolding } from "./operation-plan";
import { freeShares } from "./rebalance/engine-input";

const PETR4 = tickerSchema.parse("PETR4");
const CALL = tickerSchema.parse("PETRJ320");
const EXPIRY = sessionDateSchema.parse("2026-10-16");
const AS_OF = sessionDateSchema.parse("2026-10-01");

const series: SeriesByHolding = new Map([
  [
    holdingKey(CALL, EXPIRY),
    { underlying: PETR4, right: "call", strike: decimalStringSchema.parse("32"), expiry: EXPIRY },
  ],
]);

function factorsOf(factor: string | null): CorporateActionFactor[] {
  if (factor === null) return [];
  return [
    {
      ticker: PETR4,
      exDate: sessionDateSchema.parse("2026-09-15"),
      factor: decimalStringSchema.parse(factor),
      asOf: instantSchema.parse("2026-09-15T13:00:00.000Z"),
    },
  ];
}

let seq = 0;
function fill(
  instrument: "stock" | "call",
  side: "buy" | "sell",
  quantity: number,
  session = "2026-09-01",
): LedgerFill {
  seq += 1;
  return {
    ticker: instrument === "stock" ? PETR4 : CALL,
    assetClass: instrument === "stock" ? "stock" : "option",
    side,
    quantity,
    price: decimalStringSchema.parse("1"),
    session: sessionDateSchema.parse(session),
    seq,
    expiry: instrument === "stock" ? null : EXPIRY,
    costsCentavos: 0,
  };
}

const coveredCall = (shares: number) => [
  fill("stock", "buy", shares),
  fill("call", "sell", shares),
];

type Status = "open" | "closed" | "expired";

function cover(
  fills: readonly LedgerFill[],
  state: OperationState | null,
  factors: readonly CorporateActionFactor[],
  status: Status = "open",
  expired: readonly SessionDate[] = [],
) {
  return coveringShares({
    operation: { openedAt: sessionDateSchema.parse("2026-09-01"), status },
    fills,
    state,
    factors,
    expired: new Set(expired),
  });
}

function coverOf(
  fills: readonly LedgerFill[],
  factors: readonly CorporateActionFactor[],
  status: Status = "open",
  expired: readonly SessionDate[] = [],
) {
  const plan = planOperation(fills, series, new Map([[PETR4, factors]]), AS_OF);
  return cover(fills, plan.ok ? plan.state : null, factors, status, expired);
}

function freeOf(
  operationFills: readonly LedgerFill[],
  factor: string | null,
  unassigned: readonly LedgerFill[] = [],
  status: Status = "open",
): number {
  const factors = factorsOf(factor);
  const { holdings, refused } = rollHoldings(
    [...operationFills, ...unassigned],
    AS_OF,
    () => factors,
  );
  const positions = holdings.map((holding) => ({
    ticker: holding.ticker,
    assetClass: holding.assetClass,
    quantity: holding.position.quantity,
    corporateActionNormalizationSkipped: refused.has(holdingKey(holding.ticker, holding.expiry)),
  }));
  const free = freeShares(positions, [
    { underlying: PETR4, coveringShares: coverOf(operationFills, factors, status) },
  ]);
  return free.get(PETR4) ?? 0;
}

describe("coveringShares and freeShares (#529)", () => {
  it.each([
    ["a 1:2 split", "0.5", 100],
    ["a 10:1 reverse split", "10", 100],
    ["a 10% bonus", "0.90909091", 100],
    ["a 10% bonus on 1000", "0.90909091", 1000],
    ["a 25% bonus", "0.8", 100],
  ])("frees no covering share of a covered call opened before %s", (_, factor, shares) => {
    expect(freeOf(coveredCall(shares), factor)).toBe(0);
  });

  it("frees exactly the shares bought after the split", () => {
    expect(freeOf(coveredCall(100), "0.5", [fill("stock", "buy", 100, "2026-09-16")])).toBe(100);
  });

  it("frees only what the operation does not hold without a corporate action", () => {
    expect(freeOf(coveredCall(100), null)).toBe(0);
    expect(freeOf(coveredCall(100), null, [fill("stock", "buy", 200)])).toBe(200);
  });

  it("unlocks exactly the shares bought after a 10% bonus", () => {
    expect(freeOf(coveredCall(100), "0.90909091", [fill("stock", "buy", 40, "2026-09-16")])).toBe(
      40,
    );
  });

  it("counts the covering shares on today's basis", () => {
    expect(coverOf(coveredCall(100), factorsOf("0.5"))).toBe(200);
    expect(coverOf(coveredCall(100), factorsOf("0.90909091"))).toBe(110);
  });

  it("locks nothing over a fraction left by a bonus", () => {
    expect(coverOf(coveredCall(105), factorsOf("0.90909091"))).toBe(115);
    expect(freeOf(coveredCall(105), "0.90909091")).toBe(0);
    expect(freeOf(coveredCall(105), "0.90909091", [fill("stock", "buy", 40, "2026-09-16")])).toBe(
      40,
    );
  });

  it("is unknown when the series is unknown and the operation mixes stock and options", () => {
    expect(cover(coveredCall(100), null, [])).toBe("unknown");
    expect(cover([fill("call", "sell", 100)], null, [])).toBe(0);
    expect(cover([fill("stock", "buy", 100)], null, [])).toBe(0);
  });

  it("is unknown when a skipped adjustment leaves the options unproven beside stock", () => {
    const fills = [...coveredCall(100), fill("call", "buy", 100, "2026-09-16")];
    expect(coverOf(fills, factorsOf("0"))).toBe("unknown");
    expect(coverOf(coveredCall(100), factorsOf("0"))).toBe("unknown");
  });

  it("is zero for a skipped adjustment when the options alone are flat, or there is no stock", () => {
    const flatOptions = [
      fill("stock", "buy", 100),
      fill("call", "sell", 100),
      fill("call", "buy", 100, "2026-09-02"),
      fill("stock", "sell", 100, "2026-09-16"),
    ];
    expect(coverOf(flatOptions, factorsOf("0"))).toBe(0);
    const bare = [fill("call", "buy", 100), fill("call", "sell", 100, "2026-09-16")];
    expect(coverOf(bare, factorsOf("0"))).toBe(0);
  });

  // Both legs are undone at the pre-split count after the ex-date, grouped as closed before the
  // factor was recorded.
  const lateFactorCall = () => [
    ...coveredCall(100),
    fill("stock", "sell", 100, "2026-09-16"),
    fill("call", "buy", 100, "2026-09-16"),
  ];

  it("frees nothing of a covered call stored closed before its split was recorded", () => {
    expect(freeOf(lateFactorCall(), "0.5", [], "closed")).toBe(0);
    expect(coverOf(lateFactorCall(), factorsOf("0.5"), "closed")).toBe(100);
    expect(coverOf(lateFactorCall(), factorsOf("0.90909091"), "closed")).toBe(10);
    expect(coverOf(lateFactorCall(), factorsOf("0"), "closed")).toBe("unknown");
  });

  it("frees a normally closed covered call, with or without a later split", () => {
    const closedCall = [...coveredCall(100), fill("call", "buy", 100, "2026-09-02")];
    expect(freeOf(closedCall, null, [], "closed")).toBe(100);
    expect(freeOf(closedCall, "0.5", [], "closed")).toBe(200);
  });

  it("is zero for a closed operation with flat options, though its stock is unproven", () => {
    const fills = [
      fill("stock", "buy", 100),
      fill("call", "sell", 100),
      fill("call", "buy", 100, "2026-09-02"),
      fill("stock", "sell", 100, "2026-09-16"),
    ];
    expect(coverOf(fills, factorsOf("0.90909091"), "closed")).toBe(0);
  });

  it("is zero for a closed operation whose options have expired", () => {
    expect(coverOf(lateFactorCall(), factorsOf("0.5"), "closed", [EXPIRY])).toBe(0);
    expect(cover(lateFactorCall(), null, factorsOf("0.5"), "closed", [EXPIRY])).toBe(0);
  });

  it("is zero once settled", () => {
    expect(coverOf(lateFactorCall(), factorsOf("0.90909091"), "expired")).toBe(0);
  });

  it("never frees more than the position less the true covering shares", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 10 }),
        fc.boolean(),
        fc.integer({ min: 1, max: 50 }),
        fc.integer({ min: 0, max: 500 }),
        (ratio, reverse, lots, extra) => {
          const factor = reverse ? String(ratio) : new Decimal(1).div(ratio).toFixed(8);
          const shares = reverse ? lots * ratio * 10 : lots * 100;
          const unassigned = extra > 0 ? [fill("stock", "buy", extra, "2026-09-16")] : [];
          expect(freeOf(coveredCall(shares), factor, unassigned)).toBeLessThanOrEqual(extra);
        },
      ),
    );
  });
});
