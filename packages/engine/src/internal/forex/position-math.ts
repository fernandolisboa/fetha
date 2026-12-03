import Decimal from "decimal.js";
import type { ForexInstrument, ForexRolloverNights, ForexSwapRates } from "@fetha/contracts";
import { forexDefaults, type ForexMarginSource, type ForexSizeLimit, type Side } from "../../api";
import { defaultLeverageOf } from "./currency";
import type { RolloverWeekday } from "./us-eastern";

// ADR-0083 section 6, every figure at full decimal.js precision; the callers round once.

export function pipValueAmount(units: Decimal, pipSize: Decimal, factor: Decimal): Decimal {
  return units.times(pipSize).times(factor);
}

export function notionalAmount(units: Decimal, price: Decimal, factor: Decimal): Decimal {
  return units.times(price).times(factor);
}

function favourableMove(side: Side, entry: Decimal, price: Decimal): Decimal {
  return side === "buy" ? price.sub(entry) : entry.sub(price);
}

export function priceMoveAmount(
  side: Side,
  entry: Decimal,
  price: Decimal,
  units: Decimal,
  factor: Decimal,
): Decimal {
  return favourableMove(side, entry, price).times(units).times(factor);
}

export function favourablePips(
  side: Side,
  entry: Decimal,
  price: Decimal,
  pipSize: Decimal,
): Decimal {
  return favourableMove(side, entry, price).div(pipSize);
}

export type MarginBasis = { kind: "rate"; rate: Decimal } | { kind: "leverage"; ratio: Decimal };

export function resolveMarginBasis(
  instrument: ForexInstrument,
): MarginBasis & { source: ForexMarginSource } {
  const rule = instrument.margin;
  if (!rule) {
    return { kind: "leverage", ratio: defaultLeverageOf(instrument.pair), source: "esma_default" };
  }
  switch (rule.kind) {
    case "rate":
      return { kind: "rate", rate: new Decimal(rule.rate), source: "rate" };
    case "leverage":
      return { kind: "leverage", ratio: new Decimal(rule.ratio), source: "leverage" };
  }
}

export function marginRequired(notional: Decimal, basis: MarginBasis): Decimal {
  return basis.kind === "rate" ? notional.times(basis.rate) : notional.div(basis.ratio);
}

export function marginRate(basis: MarginBasis): Decimal {
  return basis.kind === "rate" ? basis.rate : new Decimal(1).div(basis.ratio);
}

export function marginLeverage(basis: MarginBasis): Decimal {
  return basis.kind === "rate" ? new Decimal(1).div(basis.rate) : basis.ratio;
}

export function spreadCostAmount(spread: Decimal, units: Decimal, factor: Decimal): Decimal {
  return spread.times(units).times(factor);
}

export function riskAmount(
  entry: Decimal,
  stop: Decimal,
  spread: Decimal,
  units: Decimal,
  factor: Decimal,
): Decimal {
  return entry.sub(stop).abs().add(spread).times(units).times(factor);
}

export function rewardAmount(
  entry: Decimal,
  target: Decimal,
  spread: Decimal,
  units: Decimal,
  factor: Decimal,
): Decimal {
  return target.sub(entry).abs().sub(spread).times(units).times(factor);
}

export function swapNightAmount(
  swap: ForexSwapRates,
  side: Side,
  units: Decimal,
  price: Decimal,
  pipSize: Decimal,
  factor: Decimal,
): Decimal {
  const rate = new Decimal(side === "buy" ? swap.long : swap.short);
  switch (swap.kind) {
    case "annual_rate":
      return units.times(price).times(rate).div(forexDefaults.swapDayCount).times(factor);
    case "pips_per_night":
      return units.times(pipSize).times(rate).times(factor);
  }
}

export function rolloverNightsFor(
  nights: ForexRolloverNights | undefined,
  weekday: RolloverWeekday,
): number {
  return (nights ?? forexDefaults.rolloverNights)[weekday];
}

// The largest count of `step`s whose cost, computed exactly as the reported figure is, stays
// within `limit`. The quotient off the one-step cost is rounded to decimal.js's precision, so it
// can land one step to either side of the true count; one check each way settles it.
function stepsWithin(limit: Decimal, costOf: (units: Decimal) => Decimal, step: Decimal): Decimal {
  const fits = (steps: Decimal) => costOf(steps.times(step)).lte(limit);
  const steps = limit.div(costOf(step)).floor();
  if (fits(steps.add(1))) return steps.add(1);
  return fits(steps) ? steps : steps.sub(1);
}

export function unitsByRisk(input: {
  budget: Decimal;
  riskOf: (units: Decimal) => Decimal;
  capital: Decimal;
  marginOf: (units: Decimal) => Decimal;
  step: Decimal;
}): { units: Decimal; limitedBy: ForexSizeLimit } {
  const byRisk = stepsWithin(input.budget, input.riskOf, input.step);
  const byMargin = stepsWithin(input.capital, input.marginOf, input.step);
  return byMargin.lt(byRisk)
    ? { units: byMargin.times(input.step), limitedBy: "margin" }
    : { units: byRisk.times(input.step), limitedBy: "risk" };
}
