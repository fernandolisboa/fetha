import {
  decimalStringSchema,
  quantitySchema,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import type { CorporateActionFactor, LegRole, OperationLeg, Side } from "@fetha/engine";

import { holdingKey } from "./bookkeeping";
import { rebaseByFactor, splitFactorProduct } from "./corporate-action-basis";
import type { OperationState, SeriesByHolding, SeriesFacts } from "./operation-plan";
import type { OperationRow } from "./portfolio-service";

// The series in force, whose strike the engine priced with. B3 reuses tickers across listing
// cycles (ADR-0017), so a row in force for another expiry is another series.
export function legSeriesOf(
  ticker: Ticker,
  expiry: SessionDate | null,
  inForce: ReadonlyMap<string, SeriesFacts>,
  series: SeriesByHolding,
): SeriesFacts | undefined {
  const current = inForce.get(ticker);
  if (current && current.expiry === expiry) return current;
  return expiry ? series.get(holdingKey(ticker, expiry)) : undefined;
}

// `state.legs` stay on the opening's basis (ADR-0014 Q51); this is what the user holds today,
// counted as the engine counts it. An option leg takes no event after its own expiry.
// A stored factor is visible from its ex-date's open: before it, both show the pre-event pair.
export function legsOnTodaysBasis(
  state: Pick<
    OperationState,
    "legs" | "openedAt" | "expiry" | "corporateActionNormalizationSkipped"
  >,
  visibleFactors: readonly CorporateActionFactor[],
  today: SessionDate,
): OperationLeg[] {
  // Fills from before and after the event are netted as recorded then, so no single basis fits.
  if (state.corporateActionNormalizationSkipped) return state.legs;
  return state.legs.map((leg) => {
    const through =
      leg.role !== "stock" && state.expiry && state.expiry < today ? state.expiry : today;
    const factor = splitFactorProduct(visibleFactors, state.openedAt, through);
    if (!factor.ok || factor.value.eq(1)) return leg;
    const rebased = rebaseByFactor(leg.quantity, factor, "forward");
    const quantity = quantitySchema.safeParse(rebased.quantity.floor().toNumber());
    if (!quantity.success) return leg;
    return {
      ...leg,
      quantity: quantity.data,
      entryPrice: decimalStringSchema.parse(rebased.price(leg.entryPrice).toFixed(8)),
    };
  });
}

export interface OperationLegView {
  ticker: string;
  side: Side;
  role: LegRole;
  quantity: number;
  strike: DecimalString | null;
  expiry: SessionDate | null;
  entryPrice: DecimalString;
  price: DecimalString | null;
  stale: { session: SessionDate } | null;
  fairValue: DecimalString | null;
  delta: DecimalString | null;
  impliedVolatility: DecimalString | null;
}

export function operationLegViews(row: OperationRow): OperationLegView[] {
  return row.currentLegs.map((leg) => {
    const priced = row.valuation?.pricing.legs.find((entry) => entry.leg.ticker === leg.ticker);
    const series = row.legSeries[leg.ticker];
    // On an ex-date with no new series row yet the engine derives the strike itself and does not
    // return it, so the listed one would contradict the payoff.
    const derived = priced?.notes.some(
      (note) => note.code === "option_strike_derived_across_corporate_action",
    );
    return {
      ticker: leg.ticker,
      side: leg.side,
      role: leg.role,
      quantity: leg.quantity,
      strike: series && !derived ? decimalStringSchema.parse(series.strike) : null,
      expiry: series?.expiry ?? null,
      entryPrice: leg.entryPrice,
      price: priced?.price ?? null,
      stale: priced?.stale ?? null,
      fairValue: priced?.fairValue ?? null,
      delta: priced?.greeks?.delta ?? null,
      impliedVolatility: priced?.impliedVolatility ?? null,
    };
  });
}
