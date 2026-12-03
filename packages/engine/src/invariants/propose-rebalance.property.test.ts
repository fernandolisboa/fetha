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

function afterSales(proposal: RebalanceProposal, input: ProposeRebalanceInput): number {
  return proposal.trades
    .filter((t) => t.side === "sell")
    .reduce<number>((cash, t) => cash + t.value - t.costs, input.cash);
}

function reserve(proposal: RebalanceProposal, input: ProposeRebalanceInput): number {
  return new Decimal(input.cashWeight).mul(proposal.valueBefore).ceil().toNumber();
}

describe("proposeRebalance invariants", () => {
  it("never sells more than is held, and every held quantity after is the one before plus its trades", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run(input);
        for (const line of proposal.assets) {
          const own = proposal.trades.filter((t) => t.ticker === line.ticker);
          const sold = own.filter((t) => t.side === "sell").reduce((s, t) => s + t.quantity, 0);
          const bought = own.filter((t) => t.side === "buy").reduce((s, t) => s + t.quantity, 0);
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
        const buys = proposal.trades.filter((t) => t.side === "buy");
        const cashAfterSales = afterSales(proposal, input);
        const spent = buys.reduce((sum, t) => sum + t.value + t.costs, 0);
        expect(spent).toBeLessThanOrEqual(Math.max(0, cashAfterSales - reserve(proposal, input)));
        expect(proposal.cash.after).toBe(cashAfterSales - spent);
        expect(proposal.cash.after).toBeGreaterThanOrEqual(0);
        expect(proposal.valueAfter).toBe(proposal.valueBefore - proposal.costs);
      }),
    );
  });

  it("proposes whole, positive quantities: round lots in multiples of the lot, fractional orders below one lot", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run(input);
        for (const t of proposal.trades) {
          const lot = input.assets.find((a) => a.ticker === t.ticker)?.roundLot ?? 0;
          expect(Number.isSafeInteger(t.quantity) && t.quantity > 0).toBe(true);
          if (t.market === "round_lot") expect(t.quantity % lot).toBe(0);
          else {
            expect(input.policy.lots).toBe("round_lot_and_fractional");
            expect(t.quantity).toBeLessThan(lot);
          }
          expect(t.value).toBeGreaterThanOrEqual(input.policy.minimumTrade);
        }
      }),
    );
  });

  it("proposes nothing for a portfolio within its band", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const published = run({ ...input, policy: { ...input.policy, band: decimalString("1") } });
        const widest = Decimal.max(
          ...[...published.assets, published.cash].map((line) =>
            new Decimal(line.driftBefore).abs(),
          ),
        );
        const proposal = run({
          ...input,
          policy: { ...input.policy, band: decimalString(widest.toString()) },
        });
        expect(proposal.outsideBand).toBe(false);
        expect(proposal.trades).toEqual([]);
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

  it("never takes cash below its target to buy: cash after is at least the lesser of the cash after sales and the reserve", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run(input);
        expect(proposal.cash.after).toBeGreaterThanOrEqual(
          Math.min(afterSales(proposal, input), reserve(proposal, input)),
        );
      }),
    );
  });

  // ADR-0086 "Stranded proceeds": with costs, a minimum trade, round lots only or buy_only, sale
  // proceeds can stay in cash with no clean upper bound. Without them, every underweight asset is
  // either bought up to floor(gap / price), leaving under one unit of its price unspent, or runs
  // out of budget with less than one unit of its price left; summed, cash after stays below the
  // reserve plus one unit of each underweight asset.
  it("leaves at most one unit of each underweight asset above the cash target when trading is frictionless", () => {
    fc.assert(
      fc.property(inputArbitrary(true), (generated) => {
        const input: ProposeRebalanceInput = {
          ...generated,
          policy: {
            ...generated.policy,
            minimumTrade: centavos(0),
            mode: "sell_and_buy",
            lots: "round_lot_and_fractional",
          },
        };
        const proposal = run(input);
        if (!proposal.outsideBand) return;
        const unitsOfUnderweight = input.assets
          .filter((a) =>
            new Decimal(a.targetWeight)
              .mul(proposal.valueBefore)
              .gt(new Decimal(a.price).mul(100).mul(a.held)),
          )
          .reduce((sum, a) => sum + new Decimal(a.price).mul(100).toNumber(), 0);
        expect(proposal.cash.after).toBeLessThanOrEqual(
          reserve(proposal, input) + unitsOfUnderweight,
        );
      }),
    );
  });

  it("never sells in buy_only", () => {
    fc.assert(
      fc.property(inputArbitrary(), (input) => {
        const proposal = run({ ...input, policy: { ...input.policy, mode: "buy_only" } });
        expect(proposal.trades.every((t) => t.side === "buy")).toBe(true);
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
