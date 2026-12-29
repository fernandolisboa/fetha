import { ScrollRegion } from "@/components/scroll-region";
import { Panel } from "@/modules/shell/client";

import { forexSummaryFigures, forexStrategyHasOwnTimeExit } from "../forex-summary-model";
import { forexPairLabel } from "../forex-types";
import type { ForexSummaryEntry } from "../queries";
import type { ForexStrategyCatalogEntry } from "@fetha/contracts";
import { t } from "../strings";
import { Figure } from "./forex-idea-card";
import { ForexTestSummaryButton } from "./forex-test-summary-button";

const sum = t.summaries;

function WindowsTable({ windows }: { windows: ReturnType<typeof forexSummaryFigures>["windows"] }) {
  if (windows.length === 0) return null;
  const columns = sum.windows.columns;
  return (
    <ScrollRegion>
      <table className="w-full min-w-[32rem] border-collapse text-[12px]">
        <thead>
          <tr className="border-line-soft border-b text-left">
            <th className="text-muted-foreground py-1 pr-3 font-normal">{columns.period}</th>
            <th className="text-muted-foreground py-1 pr-3 font-normal">{columns.totalReturn}</th>
            <th className="text-muted-foreground py-1 pr-3 font-normal">{columns.maxDrawdown}</th>
            <th className="text-muted-foreground py-1 font-normal">{columns.operations}</th>
          </tr>
        </thead>
        <tbody>
          {windows.map((window, index) => (
            <tr
              key={`${String(index)}-${window.period}`}
              className="border-line-soft border-b last:border-b-0"
            >
              <td className="py-1 pr-3 font-mono tabular-nums">{window.period}</td>
              <td className="py-1 pr-3 font-mono tabular-nums">{window.totalReturn}</td>
              <td className="py-1 pr-3 font-mono tabular-nums">{window.maxDrawdown}</td>
              <td className="py-1 font-mono tabular-nums">{window.operations}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

function ForexStrategySummaryRow({
  entry,
  hasOwnTimeExit,
}: {
  entry: ForexSummaryEntry;
  hasOwnTimeExit: boolean;
}) {
  const { status } = entry;
  const header = (
    <h3 className="font-mono text-[13px] tabular-nums">{forexPairLabel(entry.pair)}</h3>
  );

  if (status.kind === "not_ready" || status.kind === "spread_missing") {
    return (
      <div className="flex flex-col gap-1.5">
        {header}
        <p className="text-muted-foreground text-[13px]">
          {status.kind === "spread_missing" ? sum.spreadMissing : sum.notReady}
        </p>
      </div>
    );
  }
  if (status.kind === "history_incomplete") {
    return (
      <div className="flex flex-col gap-1.5">
        {header}
        <p className="text-muted-foreground text-[13px]">{sum.noHistoryYet}</p>
      </div>
    );
  }
  if (status.kind === "missing") {
    return (
      <div className="flex flex-col gap-1.5">
        {header}
        <ForexTestSummaryButton strategyId={entry.strategyId} pair={entry.pair} />
      </div>
    );
  }

  const figures = forexSummaryFigures(status.summary.summary);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {header}
        <span className="text-muted-foreground font-mono text-[12px] tabular-nums">
          {figures.period}
          {status.kind === "stale" ? ` · ${sum.stale}` : ""}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 @min-[26rem]:grid-cols-4">
        <Figure label={sum.figures.totalReturn} value={figures.totalReturn} />
        <Figure
          label={sum.figures.cagr}
          value={figures.cagr ?? "—"}
          hint={figures.cagr === null ? undefined : sum.annualizedBasis}
        />
        <Figure label={sum.figures.maxDrawdown} value={figures.maxDrawdown} />
        <Figure
          label={sum.figures.sharpe}
          value={figures.sharpe ?? "—"}
          hint={figures.sharpe === null ? undefined : sum.annualizedBasis}
        />
        <Figure label={sum.figures.winRate} value={figures.winRate ?? "—"} />
        <Figure label={sum.figures.operations} value={String(figures.operations)} />
        <Figure label={sum.figures.stopOuts} value={String(figures.stopOuts)} />
      </dl>
      <p className="text-muted-foreground text-xs">
        <span className="font-medium">{sum.figures.costsPaid}: </span>
        {sum.figures.spread} <span className="font-mono tabular-nums">{figures.costs.spread}</span>
        {" · "}
        {sum.figures.slippage}{" "}
        <span className="font-mono tabular-nums">{figures.costs.slippage}</span>
        {" · "}
        {figures.costs.swap === null ? (
          sum.figures.swapNotModeled
        ) : (
          <>
            {sum.figures.swap} <span className="font-mono tabular-nums">{figures.costs.swap}</span>
          </>
        )}
      </p>
      <p className="text-faint text-xs">{figures.basisLine}</p>
      {figures.notes.map((note) => (
        <p key={note} className="text-muted-foreground text-xs">
          {note}
        </p>
      ))}
      {!hasOwnTimeExit ? <p className="text-muted-foreground text-xs">{sum.timeExitNote}</p> : null}
      {figures.windows.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px] font-medium">{sum.windows.title}</p>
          <WindowsTable windows={figures.windows} />
        </div>
      ) : null}
    </div>
  );
}

// docs/adr/0090 section 10: the strategy page's own per-pair backtest summary, with walk-forward
// windows in a small hairline table, and "Testar em <par>" for a pair that still lacks one.
export function ForexStrategySummaries({
  entry,
  summaries,
}: {
  entry: ForexStrategyCatalogEntry;
  summaries: readonly ForexSummaryEntry[];
}) {
  if (summaries.length === 0) return null;
  const hasOwnTimeExit = forexStrategyHasOwnTimeExit(entry.definition);
  return (
    <Panel title={sum.title}>
      <div className="flex flex-col gap-4">
        {summaries.map((row) => (
          <div key={row.pair} className="border-line-soft border-b pb-4 last:border-b-0 last:pb-0">
            <ForexStrategySummaryRow entry={row} hasOwnTimeExit={hasOwnTimeExit} />
          </div>
        ))}
      </div>
    </Panel>
  );
}
