import Decimal from "decimal.js";
import type { SessionDate } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";
import type { CashDistributionKind, CashDistributionRecord } from "@/modules/market-data";

import { holdingKey, holdingsFromFills, type LedgerFill } from "./bookkeeping";
import { normalizeFillsForHoldingsBasis } from "./corporate-action-basis";

export interface PaperDistributionCredit {
  ticker: string;
  kind: CashDistributionKind;
  creditedOn: SessionDate;
  amountCentavos: number;
}

const JCP_WITHHOLDING_RATE = new Decimal("0.15");

function grossCentavos(quantity: number, amountPerShare: string): number {
  return new Decimal(amountPerShare).times(quantity).times(100).round().toNumber();
}

// JCP is credited net of the 15% income-tax withholding (docs/adr/0091): what
// actually lands in the account. Dividends and FII income are gross.
function netCentavos(kind: CashDistributionKind, grossAmount: number): number {
  if (kind !== "jcp") {
    return grossAmount;
  }
  const withheld = new Decimal(grossAmount).times(JCP_WITHHOLDING_RATE).round().toNumber();
  return grossAmount - withheld;
}

// docs/adr/0091 "Paper portfolios: derived, never stored": for each distribution of a ticker a
// paper portfolio holds, the position at the end of its last "com" session (fills on or before
// that session, split-adjusted forward to it like every other holding, ADR-0052 /
// corporate-action-basis) times the amount, credited on `paymentDate` once that date is on or
// before `today`. A fill dated after the "com" session never changes the credit (no look-ahead),
// since it is excluded from the position before the position is even computed. A short or zero
// position receives nothing. `distributions` is expected to already be filtered to dated rows
// (`distributionsForTickers` plus a `paymentDate !== null` filter) — an undated row is skipped
// here too, defensively.
export function creditPaperDistributions(
  fills: readonly LedgerFill[],
  distributions: readonly CashDistributionRecord[],
  today: SessionDate,
  corporateActionsByTicker: ReadonlyMap<string, readonly CorporateActionFactor[]>,
): PaperDistributionCredit[] {
  const credits: PaperDistributionCredit[] = [];
  for (const distribution of distributions) {
    const paymentDate = distribution.paymentDate;
    if (paymentDate === null || paymentDate > today) {
      continue;
    }
    const heldThrough = fills.filter(
      (fill) =>
        fill.ticker === distribution.ticker &&
        fill.assetClass === "stock" &&
        fill.session <= distribution.lastComSession,
    );
    if (heldThrough.length === 0) {
      continue;
    }
    const factors = corporateActionsByTicker.get(distribution.ticker) ?? [];
    const { fills: rebased, skippedHoldingKeys } = normalizeFillsForHoldingsBasis(
      heldThrough,
      distribution.lastComSession,
      () => distribution.ticker,
      new Map([[distribution.ticker, factors]]),
    );
    // A refused rebase (non-positive factor, or a fractional share) means the position at the com
    // session is not known on the split-adjusted basis every other holding uses: crediting the
    // unadjusted quantity would be wrong, so this distribution is skipped rather than guessed.
    if (skippedHoldingKeys.has(holdingKey(distribution.ticker, null))) {
      continue;
    }
    const [holding] = holdingsFromFills(rebased);
    const quantity = holding?.position.quantity ?? 0;
    if (quantity <= 0) {
      continue;
    }
    const gross = grossCentavos(quantity, distribution.amountPerShare);
    credits.push({
      ticker: distribution.ticker,
      kind: distribution.kind,
      creditedOn: paymentDate,
      amountCentavos: netCentavos(distribution.kind, gross),
    });
  }
  return credits;
}

export function paperDistributionCreditsCentavos(
  credits: readonly PaperDistributionCredit[],
): number {
  return credits.reduce((total, credit) => total + credit.amountCentavos, 0);
}
