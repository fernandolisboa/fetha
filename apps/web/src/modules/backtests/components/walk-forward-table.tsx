import type { BacktestMetrics, BacktestRun } from "@fetha/engine";

import { ScrollRegion } from "@/components/scroll-region";
import { formatDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercentColumn, formatSignedPercentColumn } from "@/lib/format/percent";
import { cn } from "@/lib/utils";
import { sessionDateToDisplayDate } from "@/modules/market-data";
import { Panel } from "@/modules/shell";

import { returnTone } from "../comparison";
import { formatDrawdown } from "../report";
import { t } from "../strings";

const toneClass = { up: "text-up", down: "text-down", flat: "" } as const;

function MetricCells({ metrics }: { metrics: BacktestMetrics }) {
  return (
    <>
      <td className="py-2 text-right font-mono tabular-nums">{metrics.sessions}</td>
      <td className="py-2 text-right font-mono tabular-nums">{metrics.operations}</td>
      <td
        className={cn(
          "py-2 text-right font-mono tabular-nums",
          toneClass[returnTone(metrics.totalReturn)],
        )}
      >
        {formatSignedPercentColumn(metrics.totalReturn)}
      </td>
      <td className="py-2 text-right font-mono tabular-nums">
        {formatDrawdown(metrics.maxDrawdown)}
      </td>
      <td className="py-2 text-right font-mono tabular-nums">
        {metrics.winRate ? formatPercentColumn(metrics.winRate) : "—"}
      </td>
      <td className="py-2 text-right font-mono tabular-nums">
        {metrics.profitFactor ? formatDecimal(metrics.profitFactor) : "—"}
      </td>
      <td className="py-2 text-right font-mono tabular-nums">
        {formatPercentColumn(metrics.exposure)}
      </td>
    </>
  );
}

export function WalkForwardTable({ run }: { run: BacktestRun }) {
  const columns = t.walkForward.columns;
  const windowSessions = run.config.walkForward?.windowSessions;
  return (
    <Panel
      title={t.walkForward.title}
      subtitle={
        windowSessions
          ? `${t.walkForward.windowLength.replace("{sessions}", String(windowSessions))}. ${t.walkForward.subtitle}`
          : undefined
      }
    >
      {run.walkForward === null ? (
        <p className="text-muted-foreground text-sm">{t.walkForward.unavailable}</p>
      ) : (
        <ScrollRegion>
          <table className="w-full text-left text-sm [&_td:not(:first-child)]:pl-3 [&_th:not(:first-child)]:pl-3">
            <thead>
              <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
                <th className="py-2 font-normal">{columns.window}</th>
                <th className="py-2 text-right font-normal">{columns.sessions}</th>
                <th className="py-2 text-right font-normal">{columns.operations}</th>
                <th className="py-2 text-right font-normal">{columns.totalReturn}</th>
                <th className="py-2 text-right font-normal">{columns.maxDrawdown}</th>
                <th className="py-2 text-right font-normal">{columns.winRate}</th>
                <th className="py-2 text-right font-normal">{columns.profitFactor}</th>
                <th className="py-2 text-right font-normal">{columns.exposure}</th>
              </tr>
            </thead>
            <tbody>
              {run.walkForward.map((window) => (
                <tr key={window.from} className="border-line-soft border-b">
                  <td className="py-2 font-mono tabular-nums">
                    <span className="whitespace-nowrap">
                      {formatDate(sessionDateToDisplayDate(window.from))} –
                    </span>{" "}
                    <span className="whitespace-nowrap">
                      {formatDate(sessionDateToDisplayDate(window.to))}
                    </span>
                  </td>
                  <MetricCells metrics={window.metrics} />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-line border-t font-medium">
                <td className="py-2">{t.walkForward.wholePeriod}</td>
                <MetricCells metrics={run.metrics} />
              </tr>
            </tfoot>
          </table>
        </ScrollRegion>
      )}
    </Panel>
  );
}
