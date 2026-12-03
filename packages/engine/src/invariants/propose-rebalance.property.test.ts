import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CostModel } from "@fetha/contracts";
import type { ProposeRebalanceInput, RebalanceProposal } from "../api";
import { proposeRebalance } from "../internal/propose-rebalance";
import { centavos, decimalString, quantity } from "../test/support";

const provenanceBase = {
  engineVersion: "0.1.0",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

const tickerPool = ["ABEV3", "BBAS3", "BOVA11", "HGLG11", "ITUB4", "PETR4", "VALE3", "WEGE3"];
const WEIGHT_UNITS = 10_000;

function costModelArbitrary(free: boolean): fc.Arbitrary<CostModel> {
  return fc
    .record({
      fee: free ? fc.constant("0") : fc.constantFrom("0", "0.0003", "0.001"),
      brokerage: free ? fc.constant(0) : fc.integer({ min: 0, max: 1_500 }),
    })
    .map(({ fee, brokerage }) => ({
      b3FeeRate: decimalString(fee),
      brokerage: { stockPerOrder: centavos(brokerage), optionPerOrder: centavos(brokerage) },
      optionSlippageRate: decimalString("0"),
      incomeTaxRate: decimalString("0.15"),
      monthlyStockSalesExemption: centavos(2_000_000),
    }));
}

function weightString(units: number): string {
  return new Decimal(units).div(WEIGHT_UNITS).toString();
}

function inputArbitrary(free = false): fc.Arbitrary<ProposeRebalanceInput> {
  return fc
    .uniqueArray(fc.constantFrom(...tickerPool), { minLength: 0, maxLength: 5 })
    .chain((tickers) =>
      fc.record({
        tickers: fc.constant(tickers),
        cuts: fc.array(fc.integer({ min: 0, max: WEIGHT_UNITS }), {
          minLength: tickers.length,
          maxLength: tickers.length,
        }),
        rows: fc.array(
          fc.record({
            held: fc.integer({ min: 0, max: 3_000 }),
            priceCentavos: fc.integer({ min: 1, max: 60_000 }),
            roundLot: fc.constantFrom(1, 10, 100),
          }),
          { minLength: tickers.length, maxLength: tickers.length },
        ),
        cash: fc.integer({ min: 1, max: 20_000_000 }),
        contribution: fc.option(fc.integer({ min: 0, max: 5_000_000 }), { nil: undefined }),
        band: fc.integer({ min: 0, max: 2_000 }),
        minimumTrade: fc.integer({ min: 0, max: 50_000 }),
        mode: fc.constantFrom("sell_and_buy" as const, "buy_only" as const),
        lots: fc.constantFrom("round_lot_and_fractional" as const, "round_lot_only" as const),
        costModel: costModelArbitrary(free),
      }),
    )
    .map((g) => {
      const bounds = [0, ...[...g.cuts].sort((a, b) => a - b), WEIGHT_UNITS];
      const units = bounds.slice(1).map((bound, i) => bound - (bounds[i] ?? 0));
      return {
        assets: g.tickers.map((ticker, i) => {
          const row = g.rows[i] ?? { held: 0, priceCentavos: 1, roundLot: 1 };
          return {
            ticker,
            held: row.held,
            price: decimalString(new Decimal(row.priceCentavos).div(100).toFixed(2)),
            roundLot: quantity(row.roundLot),
            targetWeight: decimalString(weightString(units[i] ?? 0)),
          };
        }),
        cash: centavos(g.cash),
        ...(g.contribution === undefined ? {} : { contribution: centavos(g.contribution) }),
        cashWeight: decimalString(weightString(units[g.tickers.length] ?? 0)),
        policy: {
          band: decimalString(weightString(g.band)),
          minimumTrade: centavos(g.minimumTrade),
          mode: g.mode,
          lots: g.lots,
        },
        costModel: g.costModel,
      };
    });
}

function run(input: ProposeRebalanceInput): RebalanceProposal {
  const result = proposeRebalance(input, provenanceBase);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function available(input: ProposeRebalanceInput): number {
  return input.cash + (input.contribution ?? 0);
}

describe("proposeRebalance invariants", () => {
  it("never sells more than is held, and every held quantity after is the one before plus its orders", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run(input);
        for (const line of proposal.assets) {
          const own = proposal.orders.filter((o) => o.ticker === line.ticker);
          const sold = own.filter((o) => o.side === "sell").reduce((s, o) => s + o.quantity, 0);
          const bought = own.filter((o) => o.side === "buy").reduce((s, o) => s + o.quantity, 0);
          expect(sold).toBeLessThanOrEqual(line.heldBefore);
          expect(line.heldAfter).toBe(line.heldBefore - sold + bought);
          expect(line.heldAfter).toBeGreaterThanOrEqual(0);
        }
      }),
    );
  });

  it("never spends more cash than is available after costs, nor dips into the cash target to buy", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run(input);
        const sales = proposal.orders.filter((o) => o.side === "sell");
        const buys = proposal.orders.filter((o) => o.side === "buy");
        const afterSales = sales.reduce((cash, o) => cash + o.value - o.costs, available(input));
        const spent = buys.reduce((sum, o) => sum + o.value + o.costs, 0);
        const reserve = new Decimal(input.cashWeight).mul(proposal.valueBefore).ceil().toNumber();
        expect(spent).toBeLessThanOrEqual(Math.max(0, afterSales - reserve));
        expect(proposal.cash.after).toBe(afterSales - spent);
        expect(proposal.cash.after).toBeGreaterThanOrEqual(0);
        expect(proposal.valueAfter).toBe(proposal.valueBefore - proposal.costs);
      }),
    );
  });

  it("proposes whole, positive quantities: round lots in multiples of the lot, fractional orders below one lot", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run(input);
        for (const o of proposal.orders) {
          const lot = input.assets.find((a) => a.ticker === o.ticker)?.roundLot ?? 0;
          expect(Number.isSafeInteger(o.quantity) && o.quantity > 0).toBe(true);
          if (o.market === "round_lot") expect(o.quantity % lot).toBe(0);
          else {
            expect(input.policy.lots).toBe("round_lot_and_fractional");
            expect(o.quantity).toBeLessThan(lot);
          }
          expect(o.value).toBeGreaterThanOrEqual(input.policy.minimumTrade);
        }
      }),
    );
  });

  it("proposes nothing for a portfolio within its band", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const total = input.assets.reduce(
          (sum, a) => sum.add(new Decimal(a.price).mul(100).mul(a.held)),
          new Decimal(available(input)),
        );
        const drifts = [
          ...input.assets.map((a) =>
            new Decimal(a.price).mul(100).mul(a.held).div(total).sub(a.targetWeight).abs(),
          ),
          new Decimal(available(input)).div(total).sub(input.cashWeight).abs(),
        ];
        const widest = Decimal.max(...drifts);
        const proposal = run({
          ...input,
          policy: { ...input.policy, band: decimalString(widest.toString()) },
        });
        expect(proposal.outsideBand).toBe(false);
        expect(proposal.orders).toEqual([]);
        expect(proposal.cash.after).toBe(proposal.cash.before);
      }),
    );
  });

  it("never leaves an asset further from its target than before when trading is free", () => {
    fc.assert(
      fc.property(inputArbitrary(true), (input) => {
        const proposal = run(input);
        for (const line of proposal.assets) {
          expect(new Decimal(line.driftAfter).abs().lte(new Decimal(line.driftBefore).abs())).toBe(
            true,
          );
        }
      }),
    );
  });

  it("moves an asset further from its target by no more than the costs' share of the value after", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run(input);
        const slack = new Decimal(proposal.costs).div(proposal.valueAfter).add("0.000001");
        for (const line of proposal.assets) {
          expect(
            new Decimal(line.driftAfter).abs().lte(new Decimal(line.driftBefore).abs().add(slack)),
          ).toBe(true);
        }
      }),
    );
  });

  it("never sells in buy_only", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run({ ...input, policy: { ...input.policy, mode: "buy_only" } });
        expect(proposal.orders.every((o) => o.side === "buy")).toBe(true);
        expect(proposal.stockSales).toBe(0);
      }),
    );
  });

  it("is deterministic and independent of the order of the assets", () => {
    fc.assert(
      fc.property(
        inputArbitrary().chain((input) =>
          fc.tuple(
            fc.constant(input),
            fc.shuffledSubarray(input.assets, {
              minLength: input.assets.length,
              maxLength: input.assets.length,
            }),
          ),
        ),
        ([input, shuffled]) => {
          const proposal = run(input);
          expect(run(input)).toEqual(proposal);
          expect(run({ ...input, assets: shuffled })).toEqual(proposal);
        },
      ),
    );
  });
});
