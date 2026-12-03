import Decimal from "decimal.js";
import type { CostModel, DecimalString } from "@fetha/contracts";
import type {
  AllocationDrift,
  LotRule,
  OrderMarket,
  ProposeRebalanceInput,
  RebalanceAsset,
  RebalanceLine,
  RebalanceOrder,
  RebalanceProposal,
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
  target: Decimal;
  gap: Decimal;
};

type Slice = { market: OrderMarket; quantity: number };

function isWeight(value: Decimal): boolean {
  return value.gte(0) && value.lte(1);
}

function isSafeCentavos(value: Decimal): boolean {
  return value.abs().lte(Number.MAX_SAFE_INTEGER);
}

function validate(input: ProposeRebalanceInput): Result<null> {
  const { assets, policy } = input;
  if (!Number.isSafeInteger(input.cash) || input.cash < 0) {
    return err(invalidInput("cash", "cash must be a non-negative integer of centavos"));
  }
  const contribution = input.contribution ?? 0;
  if (!Number.isSafeInteger(contribution) || contribution < 0) {
    return err(
      invalidInput("contribution", "a contribution must be a non-negative integer of centavos"),
    );
  }
  if (!isWeight(parseDecimal(input.cashWeight))) {
    return err(invalidInput("cashWeight", "the cash weight must lie in [0, 1]"));
  }
  if (!isWeight(parseDecimal(policy.band))) {
    return err(invalidInput("policy.band", "the band must lie in [0, 1]"));
  }
  if (!Number.isSafeInteger(policy.minimumTrade) || policy.minimumTrade < 0) {
    return err(
      invalidInput("policy.minimumTrade", "the minimum trade must be a non-negative integer"),
    );
  }

  const seen = new Set<string>();
  let weights = parseDecimal(input.cashWeight);
  let total = new Decimal(input.cash).add(contribution);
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
      return err(invalidInput(`${path}.targetWeight`, "a target weight must lie in [0, 1]"));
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
  return { ok: true, value: null };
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

function order(holding: Holding, side: Side, slice: Slice, costModel: CostModel): RebalanceOrder {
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

function sellOrders(holding: Holding, input: ProposeRebalanceInput): RebalanceOrder[] {
  const quantity = holding.gap.neg().div(holding.priceCentavos).floor().toNumber();
  return splitIntoLots(quantity, holding.asset.roundLot, input.policy.lots)
    .map((slice) => order(holding, "sell", slice, input.costModel))
    .filter((o) => o.value >= input.policy.minimumTrade && o.costs < o.value);
}

function spend(o: RebalanceOrder): number {
  return o.value + o.costs;
}

// The largest n in [0, cap] whose cost fits the budget, with no order at all (n = 0) always
// fitting; `cost` is only asked about n >= 1. A single order's cost (traded value plus a fee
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

function buyOrders(
  holding: Holding,
  input: ProposeRebalanceInput,
  budget: number,
): RebalanceOrder[] {
  const { roundLot } = holding.asset;
  const desired = holding.gap.div(holding.priceCentavos).floor().toNumber();
  const priced = (market: OrderMarket, quantity: number): RebalanceOrder =>
    order(holding, "buy", { market, quantity }, input.costModel);
  const keep = (o: RebalanceOrder): boolean => o.value >= input.policy.minimumTrade;

  const orders: RebalanceOrder[] = [];
  let left = budget;
  const lotCount = largestAffordable(Math.floor(desired / roundLot), left, (n) =>
    spend(priced("round_lot", n * roundLot)),
  );
  let bought = 0;
  if (lotCount > 0) {
    const roundLotOrder = priced("round_lot", lotCount * roundLot);
    if (keep(roundLotOrder)) {
      orders.push(roundLotOrder);
      left -= spend(roundLotOrder);
      bought = roundLotOrder.quantity;
    }
  }
  if (input.policy.lots === "round_lot_and_fractional" && roundLot > 1) {
    const cap = Math.min(desired - bought, roundLot - 1);
    const fractional = largestAffordable(cap, left, (n) => spend(priced("fractional", n)));
    if (fractional > 0) {
      const fractionalOrder = priced("fractional", fractional);
      if (keep(fractionalOrder)) orders.push(fractionalOrder);
    }
  }
  return orders;
}

function compareTickers(a: Holding, b: Holding): number {
  return a.asset.ticker < b.asset.ticker ? -1 : a.asset.ticker > b.asset.ticker ? 1 : 0;
}

function ratio(value: Decimal): DecimalString {
  return toDecimalString(value, RATIO_SCALE);
}

function drift(
  targetWeight: DecimalString,
  before: Decimal,
  after: Decimal,
  totalBefore: Decimal,
  totalAfter: Decimal,
  band: Decimal,
): AllocationDrift {
  const target = parseDecimal(targetWeight);
  const weightBefore = before.div(totalBefore);
  const weightAfter = after.div(totalAfter);
  return {
    targetWeight,
    weightBefore: ratio(weightBefore),
    weightAfter: ratio(weightAfter),
    driftBefore: ratio(weightBefore.sub(target)),
    driftAfter: ratio(weightAfter.sub(target)),
    outsideBand: weightBefore.sub(target).abs().gt(band),
  };
}

export function proposeRebalance(
  input: ProposeRebalanceInput,
  provenanceBase: ProvenanceBase,
): Result<RebalanceProposal> {
  const validation = validate(input);
  if (!validation.ok) return validation;

  const available = input.cash + (input.contribution ?? 0);
  const holdingsValue = (holdings: Holding[], held: (h: Holding) => number): Decimal =>
    holdings.reduce((sum, h) => sum.add(h.priceCentavos.mul(held(h))), new Decimal(0));

  const unpriced = input.assets.map((asset) => {
    const priceCentavos = parseDecimal(asset.price).mul(CENTAVOS_PER_REAL);
    return { asset, priceCentavos, value: priceCentavos.mul(asset.held) };
  });
  const totalBefore = unpriced.reduce((sum, h) => sum.add(h.value), new Decimal(available));
  const holdings: Holding[] = unpriced
    .map((h) => {
      const target = parseDecimal(h.asset.targetWeight).mul(totalBefore);
      return { ...h, target, gap: target.sub(h.value) };
    })
    .sort(compareTickers);

  const band = parseDecimal(input.policy.band);
  const cashTarget = parseDecimal(input.cashWeight);
  const outsideBand =
    holdings.some((h) => h.value.div(totalBefore).sub(h.asset.targetWeight).abs().gt(band)) ||
    new Decimal(available).div(totalBefore).sub(cashTarget).abs().gt(band);

  const orders: RebalanceOrder[] = [];
  if (outsideBand) {
    if (input.policy.mode === "sell_and_buy") {
      for (const holding of holdings) {
        if (holding.gap.lt(0)) orders.push(...sellOrders(holding, input));
      }
    }
    const afterSales = orders.reduce((cash, o) => cash + o.value - o.costs, available);
    const reserve = cashTarget.mul(totalBefore).ceil().toNumber();
    let budget = Math.max(0, afterSales - reserve);
    const underweight = holdings
      .filter((h) => h.gap.gt(0))
      .sort((a, b) => b.gap.comparedTo(a.gap) || compareTickers(a, b));
    for (const holding of underweight) {
      const buys = buyOrders(holding, input, budget);
      budget -= buys.reduce((sum, o) => sum + spend(o), 0);
      orders.push(...buys);
    }
  }

  const traded = new Map<string, number>();
  for (const o of orders) {
    const net = traded.get(o.ticker) ?? 0;
    traded.set(o.ticker, o.side === "buy" ? net + o.quantity : net - o.quantity);
  }
  const heldAfter = (h: Holding): number => h.asset.held + (traded.get(h.asset.ticker) ?? 0);
  const costs = orders.reduce((sum, o) => sum + o.costs, 0);
  const cashAfter = orders.reduce(
    (cash, o) => (o.side === "sell" ? cash + o.value - o.costs : cash - o.value - o.costs),
    available,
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
      orders,
      assets,
      cash: {
        before: toCentavos(available),
        after: toCentavos(cashAfter),
        ...drift(
          input.cashWeight,
          new Decimal(available),
          new Decimal(cashAfter),
          totalBefore,
          totalAfter,
          band,
        ),
      },
      valueBefore: toCentavos(totalBefore.toNumber()),
      valueAfter: toCentavos(totalAfter.toNumber()),
      costs: toCentavos(costs),
      stockSales: toCentavos(
        orders.filter((o) => o.side === "sell").reduce((sum, o) => sum + o.value, 0),
      ),
      provenance: { ...provenanceBase, truncated: [] },
    },
  };
}
