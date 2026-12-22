import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import {
  chartOutcomeThresholds,
  chartReadingKinds,
  type ChartOutcome,
  type ChartReadingKind,
} from "@fetha/engine";

import { formatPercent } from "@/lib/format/percent";
import { formatQuantity } from "@/lib/format/quantity";
import { cn } from "@/lib/utils";

import { t } from "../strings";
import { trackRecordOf, verdictOf } from "../track-record";

const strings = t.record;
const comparisons = chartReadingKinds.length * chartOutcomeThresholds.horizons.length;

const head = "py-1 pr-2 align-bottom font-normal sm:pr-3";
const cell = "py-1 pr-2 text-right font-mono whitespace-nowrap tabular-nums sm:pr-3";

const rateText = (rate: DecimalString): string =>
  formatPercent(new Decimal(rate).toFixed(3) as DecimalString);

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
      <div className="overflow-x-auto">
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
      </div>
    </div>
  );
}
