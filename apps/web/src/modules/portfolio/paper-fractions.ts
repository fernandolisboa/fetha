import Decimal from "decimal.js";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { isAtOrBefore } from "@/lib/instant";

import { splitFactorProduct, type Fraction } from "./corporate-action-basis";

export interface PaperFractionCredit {
  ticker: Ticker;
  kind: "fraction";
  creditedOn: SessionDate;
  amountCentavos: number;
}

export interface FractionClose {
  session: SessionDate;
  asOf: Instant;
  close: DecimalString;
}

export type FirstCloseFrom = (ticker: Ticker, exDate: SessionDate) => FractionClose | null;

// docs/adr/0091 (#567): B3's auction price is not reference data, so a paper portfolio sells each
// fraction at the close of the first session with trades from its ex-date.
export function creditPaperFractions(
  fractions: readonly Fraction[],
  firstCloseFrom: FirstCloseFrom,
  at: Instant,
  corporateActionsByTicker: ReadonlyMap<string, readonly CorporateActionFactor[]>,
): PaperFractionCredit[] {
  const credits: PaperFractionCredit[] = [];
  for (const { ticker, exDate, fraction } of fractions) {
    const first = firstCloseFrom(ticker, exDate);
    if (!first || !isAtOrBefore(first.asOf, at)) continue;
    // A later event before that close puts it on a newer basis than the fraction's.
    const later = splitFactorProduct(
      corporateActionsByTicker.get(ticker) ?? [],
      exDate,
      first.session,
    );
    if (!later.ok) continue;
    const amountCentavos = new Decimal(fraction)
      .mul(first.close)
      .mul(100)
      .div(later.value)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toNumber();
    credits.push({ ticker, kind: "fraction", creditedOn: first.session, amountCentavos });
  }
  return credits;
}
