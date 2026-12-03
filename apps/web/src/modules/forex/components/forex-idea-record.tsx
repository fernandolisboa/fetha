import { Badge } from "@/components/ui/badge";
import { Panel } from "@/modules/shell/client";

import { forexRecordRows } from "../forex-record-model";
import type { ForexIdeaRecordRow } from "../forex-ideas-repository";
import { t } from "../strings";
import { Figure } from "./forex-idea-card";

// docs/adr/0090 section 9's "the record": counts and sums only, per strategy and account
// currency, from the user's own score rows (reads `ForexIdeaRecordRow` as the repository's
// `record()` already aggregated it). `strategyId` reuses this on `/forex/estrategias/[id]`,
// filtered to that strategy.
export function ForexIdeaRecord({
  record,
  strategyId,
}: {
  record: readonly ForexIdeaRecordRow[];
  strategyId?: string;
}) {
  const rows = forexRecordRows(record, strategyId);
  if (rows.length === 0) return null;

  return (
    <Panel title={t.record.title}>
      <div className="flex flex-col gap-3">
        {rows.map((row) => (
          <div
            key={`${row.strategyId}-${row.currency}`}
            className="border-line-soft flex flex-col gap-2 border-b pb-3 last:border-b-0 last:pb-0"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium">
                {strategyId === undefined ? row.strategyName : ""}
              </span>
              <Badge variant="secondary" className="font-mono tabular-nums">
                {row.currency}
              </Badge>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @min-[30rem]:grid-cols-4">
              <Figure label={t.record.scored} value={String(row.scored)} />
              {row.byReason.map((reason) => (
                <Figure key={reason.label} label={reason.label} value={String(reason.count)} />
              ))}
              <Figure label={t.record.notFilled} value={String(row.notFilled)} />
              <Figure label={t.record.unscorable} value={String(row.unscorable)} />
              <Figure label={t.record.pnlSum} value={row.pnlSum} />
              <Figure label={t.record.pnlAverage} value={row.pnlAverage ?? "—"} />
            </dl>
          </div>
        ))}
      </div>
    </Panel>
  );
}
