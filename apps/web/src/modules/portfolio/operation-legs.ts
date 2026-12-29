import { decimalStringSchema, type DecimalString, type SessionDate } from "@fetha/contracts";
import type { LegRole, Side } from "@fetha/engine";

import type { OperationRow } from "./portfolio-service";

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
  return (row.state?.legs ?? []).map((leg) => {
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
      quantity: priced?.leg.quantity ?? leg.quantity,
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
