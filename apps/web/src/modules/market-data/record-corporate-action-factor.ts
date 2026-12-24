import type { DecimalString, SessionDate, Ticker } from "@fetha/contracts";

import type { Transaction } from "@/db/client";

import {
  touchCorporateActionFactor,
  upsertCorporateActionFactor,
} from "./repositories/corporate-action-repository";
import { markIvIndexPointsStale } from "./repositories/iv-index-repository";
import { boundOptionStrikeEpochs, hasStrikeEpochBefore } from "./repositories/option-repository";

export interface CorporateActionFactorRecord {
  ticker: Ticker;
  session: { date: SessionDate; open: Date };
  factor: DecimalString;
}

export async function recordCorporateActionFactor(
  tx: Transaction,
  { ticker, session, factor }: CorporateActionFactorRecord,
): Promise<{ ivIndexMarkedStale: boolean }> {
  const factorChanged = await upsertCorporateActionFactor(tx, {
    ticker,
    exDate: session.date,
    asOf: session.open,
    factor,
  });
  // A bound only re-dates a strike listed before the ex-date, and the function that finds them takes
  // minutes on an underlying with thousands of series.
  if (!(await hasStrikeEpochBefore(tx, ticker, session.open))) {
    return { ivIndexMarkedStale: false };
  }
  const boundsChanged = (await boundOptionStrikeEpochs(tx, ticker)) > 0;
  if (boundsChanged) {
    await touchCorporateActionFactor(tx, ticker, session.date);
  }
  // Either change moves the strike a stored IV index point resolved (#275); a moved bound can
  // belong to another factor.
  const ivIndexMarkedStale = boundsChanged || factorChanged;
  if (ivIndexMarkedStale) {
    await markIvIndexPointsStale(tx, ticker);
  }
  return { ivIndexMarkedStale };
}
