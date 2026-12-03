import { forexAccountCurrencySchema } from "@fetha/contracts";

import { formatForexMoney } from "./format";
import type { ForexIdeaRecordRow } from "./forex-ideas-repository";
import { forexStrategyById } from "./strategy-catalog";
import { t } from "./strings";

export type ForexRecordRowModel = {
  strategyId: string;
  strategyName: string;
  currency: string;
  scored: number;
  notFilled: number;
  unscorable: number;
  byReason: { label: string; count: number }[];
  pnlSum: string;
  pnlAverage: string | null;
};

const REASON_ORDER = ["target", "stop", "condition", "time", "stop_out"] as const;

// docs/adr/0090 section 9's "the record": display rows only, built from the repository's own SQL
// aggregates (counts and summed/averaged minor units), never recomputed here. `strategyId`
// restricts it to one strategy's rows, for reuse on the strategy page (section 9's last
// paragraph). `row.currency` is parsed rather than cast: the repository derives it from a score
// row's own currency or a stored idea's account snapshot, both written only as that type, but a
// row whose currency the catalog no longer recognizes is skipped rather than mis-formatted.
export function forexRecordRows(
  rows: readonly ForexIdeaRecordRow[],
  strategyId?: string,
): ForexRecordRowModel[] {
  return rows
    .filter((row) => strategyId === undefined || row.strategyId === strategyId)
    .flatMap((row) => {
      const parsed = forexAccountCurrencySchema.safeParse(row.currency);
      if (!parsed.success) return [];
      const currency = parsed.data;
      const entry = forexStrategyById(row.strategyId);
      return [
        {
          strategyId: row.strategyId,
          strategyName: entry?.definition.name ?? row.strategyId,
          currency: row.currency,
          scored: row.scored,
          notFilled: row.notFilled,
          unscorable: row.unscorable,
          byReason: REASON_ORDER.map((reason) => ({
            label: t.record.reason[reason],
            count: row.closedByReason[reason] ?? 0,
          })),
          pnlSum: formatForexMoney(row.pnlMinorSum, currency),
          pnlAverage:
            row.pnlMinorAverage === null ? null : formatForexMoney(row.pnlMinorAverage, currency),
        },
      ];
    });
}
