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

// Returns whether the ticker's IV index points were marked stale.
export async function recordCorporateActionFactor(
  tx: Transaction,
  { ticker, session, factor }: CorporateActionFactorRecord,
): Promise<boolean> {
  const factorChanged = await upsertCorporateActionFactor(tx, {
    ticker,
    exDate: session.date,
    asOf: session.open,
    factor,
  });
  const boundsChanged = (await boundOptionStrikeEpochs(tx, ticker)) > 0;
  if (boundsChanged) {
    await touchCorporateActionFactor(tx, ticker, session.date);
  }
  // Either change moves the strike a stored IV index point resolved (#275). A new factor alone
  // only reaches strikes listed before its ex-date; a moved bound can belong to another factor.
  const stale =
    boundsChanged || (factorChanged && (await hasStrikeEpochBefore(tx, ticker, session.open)));
  if (stale) {
    await markIvIndexPointsStale(tx, ticker);
  }
  return stale;
}
