import {
  chartOutcomeThresholds,
  chartReadingKinds,
  type ChartOutcome,
  type ChartReadingKind,
} from "@fetha/engine";

import { ScrollRegion } from "@/components/scroll-region";
import { formatQuantity } from "@/lib/format/quantity";
import { cn } from "@/lib/utils";

import { rateText } from "../sentences";
import { t } from "../strings";
import { trackRecordOf, verdictOf } from "../track-record";

const strings = t.record;
const comparisons = chartReadingKinds.length * chartOutcomeThresholds.horizons.length;

const head = "py-1 pr-2 align-bottom font-normal sm:pr-3";
const cell = "py-1 pr-2 text-right font-mono whitespace-nowrap tabular-nums sm:pr-3";

interface RecordProps {
  outcomes: readonly ChartOutcome[];
  kind: ChartReadingKind;
  heading: boolean;
}

function KindHeading({ kind }: { kind: ChartReadingKind }) {
  return (
    <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
      {strings.kind[kind]}
    </p>
  );
}

export function TrackRecordVerdictLine({ outcomes, kind, heading }: RecordProps) {
  return (
    <div className="flex flex-col gap-1">
      {heading && <KindHeading kind={kind} />}
      <p className="text-foreground text-[13px]">
        {strings.verdict[verdictOf(trackRecordOf(outcomes, kind))](comparisons)}
      </p>
    </div>
  );
}

export function TrackRecordGrid({ outcomes, kind, heading }: RecordProps) {
  const record = trackRecordOf(outcomes, kind);
  return (
    <div className="flex flex-col gap-1">
      {heading && <KindHeading kind={kind} />}
      <ScrollRegion>
        <table className="w-full text-left text-[11px] sm:text-xs">
          <thead>
            <tr className="text-muted-foreground border-line-soft border-b text-[11px] sm:uppercase">
              <th className={head}>{strings.columns.horizon}</th>
              <th className={cn(head, "text-right")}>{strings.columns.occurrences}</th>
              <th className={cn(head, "text-right")}>{strings.columns.rate}</th>
              <th className={cn(head, "text-right")}>{strings.columns.ordinary}</th>
              <th className="py-1 align-bottom font-normal">{strings.columns.verdict}</th>
            </tr>
          </thead>
          <tbody>
            {record.map((outcome) => (
              <tr key={outcome.horizon} className="border-line-soft border-b last:border-b-0">
                <td className="py-1 pr-2 whitespace-nowrap sm:pr-3">
                  {strings.horizon(outcome.horizon)}
                </td>
                <td className={cell}>{formatQuantity(outcome.occurrences)}</td>
                {outcome.verdict === "insufficient_sample" ? (
                  <td className="text-muted-foreground py-1" colSpan={3}>
                    {strings.insufficient}
                  </td>
                ) : (
                  <>
                    <td className={cell}>{rateText(outcome.statistics.rate)}</td>
                    <td className={cell}>{rateText(outcome.statistics.ordinaryRate)}</td>
                    <td className="py-1 whitespace-nowrap">
                      {strings.rowVerdict[outcome.verdict]}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </div>
  );
}

export function TrackRecordTable(props: RecordProps) {
  return (
    <div className="flex flex-col gap-1">
      <TrackRecordVerdictLine {...props} />
      <TrackRecordGrid {...props} heading={false} />
    </div>
  );
}
