import {
  chartOutcomeThresholds,
  chartReadingKinds,
  type ChartOutcome,
  type ChartReadingKind,
} from "@fetha/engine";

import { formatPercent } from "@/lib/format/percent";

import { t } from "../strings";
import { trackRecordOf, verdictOf } from "../track-record";

const strings = t.record;
const comparisons = chartReadingKinds.length * chartOutcomeThresholds.horizons.length;

const cell = "py-1 pr-3 text-right font-mono whitespace-nowrap tabular-nums";

export function TrackRecordTable({
  outcomes,
  kind,
  heading,
}: {
  outcomes: readonly ChartOutcome[];
  kind: ChartReadingKind;
  heading: boolean;
}) {
  const record = trackRecordOf(outcomes, kind);
  return (
    <div className="flex flex-col gap-1">
      {heading && (
        <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
          {strings.kind[kind]}
        </p>
      )}
      <p className="text-muted-foreground text-xs">
        {strings.verdict[verdictOf(record)](comparisons)}
      </p>
      <div className="@container/table overflow-x-auto">
        <table className="w-full text-left text-xs" data-stacked="">
          <thead>
            <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
              <th className="py-1 pr-3 font-normal">{strings.columns.horizon}</th>
              <th className="py-1 pr-3 text-right font-normal">{strings.columns.occurrences}</th>
              <th className="py-1 pr-3 text-right font-normal">{strings.columns.rate}</th>
              <th className="py-1 pr-3 text-right font-normal">{strings.columns.ordinary}</th>
              <th className="py-1 font-normal">{strings.columns.verdict}</th>
            </tr>
          </thead>
          <tbody>
            {record.map((outcome) => (
              <tr key={outcome.horizon} className="border-line-soft border-b last:border-b-0">
                <td className="py-1 pr-3 whitespace-nowrap" data-stack="title">
                  {strings.horizon(outcome.horizon)}
                </td>
                <td className={cell} data-label={strings.columns.occurrences}>
                  {outcome.occurrences}
                </td>
                {outcome.verdict === "insufficient_sample" ? (
                  <td className="text-muted-foreground py-1" colSpan={3} data-stack="full">
                    {strings.insufficient}
                  </td>
                ) : (
                  <>
                    <td className={cell} data-label={strings.columns.rate}>
                      {formatPercent(outcome.statistics.rate)}
                    </td>
                    <td className={cell} data-label={strings.columns.ordinary}>
                      {formatPercent(outcome.statistics.ordinaryRate)}
                    </td>
                    <td className="py-1 whitespace-nowrap" data-label={strings.columns.verdict}>
                      {strings.rowVerdict[outcome.verdict]}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
