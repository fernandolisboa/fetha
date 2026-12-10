import { Badge } from "@/components/ui/badge";
import { Panel } from "@/modules/shell/client";

import {
  forexOpinionRecordRows,
  forexRecordRows,
  type ForexOpinionRecordRow,
} from "../forex-record-model";
import type { ForexIdeaRecordRow } from "../forex-ideas-repository";
import { t } from "../strings";
import { Figure } from "./forex-idea-card";

// docs/adr/0090 section 9's "the record": counts and sums only, per strategy and account
// currency, from the user's own score rows (reads `ForexIdeaRecordRow` as the repository's
// `record()` already aggregated it). `strategyId` reuses this on `/forex/estrategias/[id]`,
// filtered to that strategy. `opinionRecord` (section 14), separate from these strategy rows and
// hidden when empty, is the same aggregates grouped by Fetha's own latest verdict instead.
export function ForexIdeaRecord({
  record,
  opinionRecord,
  strategyId,
}: {
  record: readonly ForexIdeaRecordRow[];
  opinionRecord?: readonly ForexOpinionRecordRow[];
  strategyId?: string;
}) {
  const rows = forexRecordRows(record, strategyId);
  const opinionRows = forexOpinionRecordRows(opinionRecord ?? []);
  if (rows.length === 0 && opinionRows.length === 0) return null;

  return (
    <Panel title={t.record.title}>
      <div className="flex flex-col gap-4">
        {rows.length > 0 ? (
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
        ) : null}
        {opinionRows.length > 0 ? (
          <div className="flex flex-col gap-3" data-testid="forex-opinion-record">
            <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
              {t.opinion.recordTitle}
            </p>
            {opinionRows.map((row) => (
              <div
                key={`${row.verdict}-${row.currency}`}
                className="border-line-soft flex flex-col gap-2 border-b pb-3 last:border-b-0 last:pb-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium">{row.verdictLabel}</span>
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
        ) : null}
      </div>
    </Panel>
  );
}
