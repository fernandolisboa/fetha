import Decimal from "decimal.js";
import type { CostModel, DecimalString } from "@fetha/contracts";
import type {
  AllocationDrift,
  LotRule,
  OrderMarket,
  ProposeRebalanceInput,
  RebalanceAsset,
  RebalanceLine,
  RebalanceProposal,
  RebalanceTrade,
  Result,
  Side,
} from "../api";
import {
  CENTAVOS_PER_REAL,
  PRICE_SCALE,
  RATIO_SCALE,
  parseDecimal,
  toDecimalString,
} from "./decimal";
import { err, invalidInput } from "./errors";
import { fillCosts } from "./fill-pricing";
import type { ProvenanceBase } from "./provenance";
import { toCentavos, toQuantity } from "./scalars";

type Holding = {
  asset: RebalanceAsset;
  priceCentavos: Decimal;
  value: Decimal;
  gap: Decimal;
};

type Slice = { market: OrderMarket; quantity: number };

function isWeight(value: Decimal): boolean {
  return value.gte(0) && value.lte(1) && value.decimalPlaces() <= RATIO_SCALE;
}

function isSafeCentavos(value: Decimal): boolean {
  return value.abs().lte(Number.MAX_SAFE_INTEGER);
}

function validate(input: ProposeRebalanceInput): Result<void> {
  const { assets, policy } = input;
  if (!Number.isSafeInteger(input.cash) || input.cash < 0) {
    return err(invalidInput("cash", "cash must be a non-negative integer of centavos"));
  }
  if (!isWeight(parseDecimal(input.cashWeight))) {
    return err(
      invalidInput("cashWeight", "the cash weight must lie in [0, 1], to at most six places"),
    );
  }
  if (!isWeight(parseDecimal(policy.band))) {
    return err(invalidInput("policy.band", "the band must lie in [0, 1], to at most six places"));
  }
  if (!Number.isSafeInteger(policy.minimumTrade) || policy.minimumTrade < 0) {
    return err(
      invalidInput("policy.minimumTrade", "the minimum trade must be a non-negative integer"),
    );
  }

  const seen = new Set<string>();
  let weights = parseDecimal(input.cashWeight);
  let total = new Decimal(input.cash);
  for (const [i, asset] of assets.entries()) {
    const path = `assets[${String(i)}]`;
    if (seen.has(asset.ticker)) {
      return err(invalidInput(`${path}.ticker`, `${asset.ticker} appears more than once`));
    }
    seen.add(asset.ticker);
    if (!Number.isSafeInteger(asset.held) || asset.held < 0) {
      return err(invalidInput(`${path}.held`, "a held quantity must be a non-negative integer"));
    }
    const price = parseDecimal(asset.price);
    if (price.lte(0) || price.decimalPlaces() > PRICE_SCALE) {
      return err(
        invalidInput(`${path}.price`, "a price must be positive and quoted to the centavo"),
      );
    }
    if (!Number.isSafeInteger(asset.roundLot) || asset.roundLot < 1) {
      return err(invalidInput(`${path}.roundLot`, "a round lot must be a positive integer"));
    }
    const weight = parseDecimal(asset.targetWeight);
    if (!isWeight(weight)) {
      return err(
        invalidInput(
          `${path}.targetWeight`,
          "a target weight must lie in [0, 1], to at most six places",
        ),
      );
    }
    const value = price.mul(CENTAVOS_PER_REAL).mul(asset.held);
    if (!isSafeCentavos(value)) {
      return err(invalidInput(`${path}.held`, "the holding's value exceeds a safe integer"));
    }
    weights = weights.add(weight);
    total = total.add(value);
  }
  if (!weights.eq(1)) {
    return err(
      invalidInput(
        "assets",
        `target weights and the cash weight must sum to exactly 1, got ${weights.toString()}`,
      ),
    );
  }
  if (!isSafeCentavos(total)) {
    return err(invalidInput("assets", "the portfolio's value exceeds a safe integer"));
  }
  if (total.lte(0)) {
    return err(invalidInput("cash", "there is nothing to rebalance: the portfolio is worth zero"));
  }
  return { ok: true, value: undefined };
}

function splitIntoLots(quantity: number, roundLot: number, lots: LotRule): Slice[] {
  const roundLotQuantity = Math.floor(quantity / roundLot) * roundLot;
  const rest = quantity - roundLotQuantity;
  const slices: Slice[] = [];
  if (roundLotQuantity > 0) slices.push({ market: "round_lot", quantity: roundLotQuantity });
  if (rest > 0 && lots === "round_lot_and_fractional") {
    slices.push({ market: "fractional", quantity: rest });
  }
  return slices;
}

function trade(holding: Holding, side: Side, slice: Slice, costModel: CostModel): RebalanceTrade {
  return {
    ticker: holding.asset.ticker,
    side,
    market: slice.market,
    quantity: toQuantity(slice.quantity),
    price: toDecimalString(parseDecimal(holding.asset.price), PRICE_SCALE),
    value: toCentavos(holding.priceCentavos.mul(slice.quantity).toNumber()),
    costs: fillCosts(costModel, holding.asset.price, slice.quantity, "stock"),
  };
}

function sellTrades(holding: Holding, input: ProposeRebalanceInput): RebalanceTrade[] {
  const quantity = holding.gap.neg().div(holding.priceCentavos).floor().toNumber();
  return splitIntoLots(quantity, holding.asset.roundLot, input.policy.lots)
    .map((slice) => trade(holding, "sell", slice, input.costModel))
    .filter((t) => t.value >= input.policy.minimumTrade && t.costs < t.value);
}

function spend(t: RebalanceTrade): number {
  return t.value + t.costs;
}

// The largest n in [0, cap] whose cost fits the budget, with no trade at all (n = 0) always
// fitting; `cost` is only asked about n >= 1. A single trade's cost (traded value plus a fee
// rounded half-up plus a flat brokerage) never falls as its quantity grows, so the search is a
// plain bisection.
function largestAffordable(cap: number, budget: number, cost: (n: number) => number): number {
  let low = 0;
  let high = cap;
  while (low < high) {
    const mid = low + Math.ceil((high - low) / 2);
    if (cost(mid) <= budget) low = mid;
    else high = mid - 1;
  }
  return low;
}

function buyTrades(
  holding: Holding,
  input: ProposeRebalanceInput,
  budget: number,
): RebalanceTrade[] {
  const { roundLot } = holding.asset;
  const desired = holding.gap.div(holding.priceCentavos).floor().toNumber();
  const priced = (market: OrderMarket, quantity: number): RebalanceTrade =>
    trade(holding, "buy", { market, quantity }, input.costModel);
  const keep = (t: RebalanceTrade): boolean => t.value >= input.policy.minimumTrade;

  const trades: RebalanceTrade[] = [];
  let left = budget;
  const lotCount = largestAffordable(Math.floor(desired / roundLot), left, (n) =>
    spend(priced("round_lot", n * roundLot)),
  );
  let bought = 0;
  if (lotCount > 0) {
    const roundLotTrade = priced("round_lot", lotCount * roundLot);
    if (keep(roundLotTrade)) {
      trades.push(roundLotTrade);
      left -= spend(roundLotTrade);
      bought = roundLotTrade.quantity;
    }
  }
  if (input.policy.lots === "round_lot_and_fractional" && roundLot > 1) {
    const cap = Math.min(desired - bought, roundLot - 1);
    const fractional = largestAffordable(cap, left, (n) => spend(priced("fractional", n)));
    if (fractional > 0) {
      const fractionalTrade = priced("fractional", fractional);
      if (keep(fractionalTrade)) trades.push(fractionalTrade);
    }
  }
  return trades;
}

export function codeUnitCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function ratio(value: Decimal): DecimalString {
  return toDecimalString(value, RATIO_SCALE);
}

// The band is checked against the drift as the artifact publishes it (RATIO_SCALE), so a
// reported drift equal to the band reads as inside it.
function publishedDrift(value: Decimal, total: Decimal, targetWeight: DecimalString): Decimal {
  return value.div(total).sub(targetWeight).toDecimalPlaces(RATIO_SCALE);
}

function drift(
  targetWeight: DecimalString,
  before: Decimal,
  after: Decimal,
  totalBefore: Decimal,
  totalAfter: Decimal,
  band: Decimal,
): AllocationDrift {
  const driftBefore = publishedDrift(before, totalBefore, targetWeight);
  return {
    targetWeight: ratio(parseDecimal(targetWeight)),
    weightBefore: ratio(before.div(totalBefore)),
    weightAfter: ratio(after.div(totalAfter)),
    driftBefore: ratio(driftBefore),
    driftAfter: ratio(publishedDrift(after, totalAfter, targetWeight)),
    outsideBand: driftBefore.abs().gt(band),
  };
}

export function proposeRebalance(
  input: ProposeRebalanceInput,
  provenanceBase: ProvenanceBase,
): Result<RebalanceProposal> {
  const validation = validate(input);
  if (!validation.ok) return validation;

  const cashBefore: number = input.cash;
  const holdingsValue = (holdings: Holding[], held: (h: Holding) => number): Decimal =>
    holdings.reduce((sum, h) => sum.add(h.priceCentavos.mul(held(h))), new Decimal(0));

  const unpriced = input.assets.map((asset) => {
    const priceCentavos = parseDecimal(asset.price).mul(CENTAVOS_PER_REAL);
    return { asset, priceCentavos, value: priceCentavos.mul(asset.held) };
  });
  const totalBefore = unpriced.reduce((sum, h) => sum.add(h.value), new Decimal(cashBefore));
  const holdings: Holding[] = unpriced
    .map((h) => ({
      ...h,
      gap: parseDecimal(h.asset.targetWeight).mul(totalBefore).sub(h.value),
    }))
    .sort((a, b) => codeUnitCompare(a.asset.ticker, b.asset.ticker));

  const band = parseDecimal(input.policy.band);
  const cashTarget = parseDecimal(input.cashWeight);
  const outsideBand =
    holdings.some((h) =>
      publishedDrift(h.value, totalBefore, h.asset.targetWeight).abs().gt(band),
    ) || publishedDrift(new Decimal(cashBefore), totalBefore, input.cashWeight).abs().gt(band);

  const trades: RebalanceTrade[] = [];
  if (outsideBand) {
    if (input.policy.mode === "sell_and_buy") {
      for (const holding of holdings) {
        if (holding.gap.lt(0)) trades.push(...sellTrades(holding, input));
      }
    }
    const afterSales = trades.reduce((cash, t) => cash + t.value - t.costs, cashBefore);
    const reserve = cashTarget.mul(totalBefore).ceil().toNumber();
    let budget = Math.max(0, afterSales - reserve);
    const underweight = holdings
      .filter((h) => h.gap.gt(0))
      .sort((a, b) => b.gap.comparedTo(a.gap) || codeUnitCompare(a.asset.ticker, b.asset.ticker));
    for (const holding of underweight) {
      const buys = buyTrades(holding, input, budget);
      budget -= buys.reduce((sum, t) => sum + spend(t), 0);
      trades.push(...buys);
    }
  }

  const traded = new Map<string, number>();
  for (const t of trades) {
    const net = traded.get(t.ticker) ?? 0;
    traded.set(t.ticker, t.side === "buy" ? net + t.quantity : net - t.quantity);
  }
  const heldAfter = (h: Holding): number => h.asset.held + (traded.get(h.asset.ticker) ?? 0);
  const costs = trades.reduce((sum, t) => sum + t.costs, 0);
  const cashAfter = trades.reduce(
    (cash, t) => (t.side === "sell" ? cash + t.value - t.costs : cash - t.value - t.costs),
    cashBefore,
  );
  const totalAfter = holdingsValue(holdings, heldAfter).add(cashAfter);

  const assets: RebalanceLine[] = holdings.map((h) => ({
    ticker: h.asset.ticker,
    heldBefore: h.asset.held,
    heldAfter: heldAfter(h),
    ...drift(
      h.asset.targetWeight,
      h.value,
      h.priceCentavos.mul(heldAfter(h)),
      totalBefore,
      totalAfter,
      band,
    ),
  }));

  return {
    ok: true,
    value: {
      outsideBand,
      trades,
      assets,
      cash: {
        before: toCentavos(cashBefore),
        after: toCentavos(cashAfter),
        ...drift(
          input.cashWeight,
          new Decimal(cashBefore),
          new Decimal(cashAfter),
          totalBefore,
          totalAfter,
          band,
        ),
      },
      valueBefore: toCentavos(totalBefore.toNumber()),
      valueAfter: toCentavos(totalAfter.toNumber()),
      costs: toCentavos(costs),
      provenance: { ...provenanceBase, truncated: [] },
    },
  };
}
