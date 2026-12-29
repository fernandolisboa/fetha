import type { ReactNode } from "react";
import { Decimal } from "decimal.js";
import type { Centavos, DecimalString, RiskProfile } from "@fetha/contracts";
import type {
  BacktestRun,
  EquityPoint,
  LimitMode,
  MissedEntryReason,
  NoteCode,
  RiskLimit,
} from "@fetha/engine";

import { formatBRL, formatSignedBRL } from "@/lib/format/brl";
import { formatDate, formatDateTime } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent, formatSignedPercent } from "@/lib/format/percent";
import { sessionDateToDisplayDate } from "@/modules/market-data";
import { Panel } from "@/modules/shell";

import {
  cdiText,
  formatDrawdown,
  markedAtPeriodEnd,
  profitFactorText,
  totalReturnText,
  winRateText,
} from "../report";
import { noteMessage, t } from "../strings";
import { DistributionChart } from "./distribution-chart";
import { DrawdownChart } from "./drawdown-chart";
import { EquityCurveChart } from "./equity-curve-chart";
import { WalkForwardTable } from "./walk-forward-table";

const missedEntryReasonLabel: Record<MissedEntryReason, string> = {
  no_trades: "sem negócios na sessão",
  limit_breach: "estouro de limite",
  no_series_match: "nenhuma série encontrada",
  degenerate_strikes: "strikes degenerados",
  unsizeable: "não foi possível dimensionar",
};

const riskLimitLabel: Record<RiskLimit, string> = {
  maxLossPerOperation: "perda máxima por operação",
  maxExposurePerOperation: "exposição máxima por operação",
  maxOpenOperations: "operações abertas simultâneas",
  maxPremiumBought: "prêmio máximo comprado",
};

// The run's own declared limits, formatted for display beside the limit
// breaches panel: an empty breaches table alone reads as "no limits were
// ever checked", not as "these specific limits were checked and never
// breached".
export function declaredLimitValues(limits: RiskProfile["limits"]): Record<RiskLimit, string> {
  return {
    maxLossPerOperation: formatPercent(limits.maxLossPerOperation),
    maxExposurePerOperation: formatPercent(limits.maxExposurePerOperation),
    maxOpenOperations: String(limits.maxOpenOperations),
    maxPremiumBought: formatPercent(limits.maxPremiumBought),
  };
}

export function limitModeLabel(mode: LimitMode): string {
  return mode === "enforce" ? t.report.limitBreaches.modeEnforce : t.report.limitBreaches.modeWarn;
}

function NotesFor({ run, codes }: { run: BacktestRun; codes: NoteCode[] }) {
  const notes = run.notes.filter((note) => codes.includes(note.code));
  if (notes.length === 0) {
    return null;
  }
  return (
    <ul className="text-muted-foreground mt-1 flex flex-col gap-0.5 text-xs">
      {notes.map((note, index) => (
        <li key={`${note.code}-${String(index)}`}>{noteMessage(note.code)}</li>
      ))}
    </ul>
  );
}

function DeclaredLimits({ riskProfile, mode }: { riskProfile: RiskProfile; mode: LimitMode }) {
  const values = declaredLimitValues(riskProfile.limits);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      <span className="text-muted-foreground tracking-[0.06em] uppercase">
        {t.report.limitBreaches.declaredLimits} · {limitModeLabel(mode)}
      </span>
      {(Object.keys(riskLimitLabel) as RiskLimit[]).map((limit) => (
        <span key={limit} className="font-mono tabular-nums">
          {riskLimitLabel[limit]}: {values[limit]}
        </span>
      ))}
    </div>
  );
}

function Stat({
  label,
  value,
  help,
  notes,
}: {
  label: string;
  value: string;
  help: ReactNode;
  notes?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">{label}</p>
        <p className="text-muted-foreground text-xs text-pretty">{help}</p>
        {notes}
      </div>
      <p className="font-mono text-[18px] whitespace-nowrap tabular-nums">{value}</p>
    </div>
  );
}

// The CDI's own return over the run's sessions, as a fraction of the initial capital.
export function cdiReturn(
  initialCapital: Centavos,
  cdi: readonly Centavos[] | null,
): string | null {
  const last = cdi?.at(-1);
  if (last === undefined || initialCapital <= 0) return null;
  return formatPercent(new Decimal(last).div(initialCapital).minus(1).toFixed(6) as DecimalString);
}

const equityDrawdownCodes: NoteCode[] = ["negative_cash"];
const annualizedCodes: NoteCode[] = ["short_window_not_annualized", "non_positive_equity"];
const limitBreachCodes: NoteCode[] = ["limit_breach_warned"];
// ADR-0041: sessions.metrics is computed over observed sessions only (a universe candle present,
// past the strategy's own warm-up); either exclusion, when it applies, is surfaced beside the
// Sessions stat rather than the general notes panel, the same treatment annualizedCodes already
// gives short_window_not_annualized beside cagr/sharpe.
const sessionsCodes: NoteCode[] = ["candle_less_sessions_excluded", "warm_up_sessions_excluded"];
// `run-backtest.ts` (packages/engine) assembles `BacktestRun.notes` from the
// metrics notes plus seven run-level codes: `negative_cash`,
// `limit_breach_warned`, `non_positive_equity`,
// `option_strike_derived_across_corporate_action` and
// `option_strike_unadjusted_across_corporate_action` (ADR-0013 `0.8.0`
// addendum, the legacy code is repurposed, not retired —
// it now means "this strike may not reflect a corporate action"),
// `warm_up_sessions_excluded` and `candle_less_sessions_excluded` (ADR-0041).
// Both strike-adjustment codes fire once, run-wide, never per operation (#69
// part 2), so neither gets the `operationCodes`-style treatment a note the
// engine attaches to a specific operation or fill would — that would hide it
// everywhere a run has no operations-table row to render it beside; both fall
// through to the general notes panel instead, same as any other run-level
// code with no dedicated spot of its own.
// `no_operation`,
// `less_than_one_effective_unit` and `no_risk_profile` are valid `NoteCode`
// union members but the run never emits them here — the first two are
// per-operation/per-fill notes `priceOperation` and settlement produce and
// the engine does not roll up onto the run. `no_risk_profile` *is*
// engine-emitted, in three files (price-operation.ts, stock-pricing.ts,
// mark-to-market.ts, packages/engine/src/internal/notes.ts's
// NO_RISK_PROFILE_NOTE); what keeps it out of a backtest report is that
// backtests/actions.ts refuses to create a run without a declared risk
// profile, and that profile rides on the run into every pricing call
// (this corrects an earlier, mistaken instruction to filter it as if it
// were never emitted). If the report should ever show the per-operation
// notes, the engine needs to roll them up onto the run first (see the
// follow-up issue filed for this).
const surfacedCodes: NoteCode[] = [
  ...equityDrawdownCodes,
  ...annualizedCodes,
  ...limitBreachCodes,
  ...sessionsCodes,
];

// Every note code this panel surfaces beside a specific chart, stat or
// table: anything a run carries outside this set falls through to the
// generic notes panel instead (`generalNotesFor`, below). Exported so the
// operations-table attachment has something other than a
// rendered DOM to assert against.
export const surfacedNoteCodes: NoteCode[] = surfacedCodes;

export function generalNotesFor(run: BacktestRun): BacktestRun["notes"] {
  return run.notes.filter((note) => !surfacedCodes.includes(note.code));
}

// Per-session equity returns, not operation P&L over starting capital:
// an operation's P&L divided by the run's *starting* capital ignores
// compounding and folds in period_end marks the engine already excludes
// from winRate/profitFactor, both of which distort the histogram. The
// first session's own return (from `initialCapital` into the first equity
// point) is included, not dropped: it is as real a session as any other.
// A base that is zero *or negative* is skipped rather
// than only a base of exactly zero: a run that went insolvent and then
// recovered (equity −R$10,00 → −R$5,00) is a 50% improvement, not the 50%
// loss the unsigned ratio of two negatives would otherwise report.
export function sessionReturns(initialCapital: Centavos, equityCurve: EquityPoint[]): number[] {
  const returns: number[] = [];
  let previousEquity: number = initialCapital;
  for (const point of equityCurve) {
    if (previousEquity <= 0) {
      previousEquity = point.equity;
      continue;
    }
    returns.push(new Decimal(point.equity).minus(previousEquity).div(previousEquity).toNumber());
    previousEquity = point.equity;
  }
  return returns;
}

function Metrics({ run, cdi }: { run: BacktestRun; cdi: Centavos[] | null }) {
  const { metrics } = run;
  const labels = t.report.metrics;
  const help = t.report.help;
  const cdiValue = cdiReturn(run.config.initialCapital, cdi);
  return (
    <Panel className="@container">
      <div className="grid gap-x-6 gap-y-4 @min-[36rem]:grid-cols-2">
        <Stat
          label={labels.totalReturn}
          value={formatSignedPercent(metrics.totalReturn)}
          help={totalReturnText(run)}
          notes={
            cdiValue === null ? undefined : (
              <p className="text-xs text-pretty">{cdiText(run, cdiValue)}</p>
            )
          }
        />
        <Stat
          label={labels.maxDrawdown}
          value={formatDrawdown(metrics.maxDrawdown)}
          help={
            new Decimal(metrics.maxDrawdown).isZero()
              ? help.noDrawdown
              : help.maxDrawdown(formatPercent(metrics.maxDrawdown))
          }
        />
        <Stat
          label={labels.winRate}
          value={metrics.winRate ? formatPercent(metrics.winRate) : "—"}
          help={winRateText(run)}
        />
        <Stat
          label={labels.profitFactor}
          value={metrics.profitFactor ? formatDecimal(metrics.profitFactor) : "—"}
          help={profitFactorText(run)}
        />
        <Stat label={labels.operations} value={String(metrics.operations)} help={help.operations} />
        <Stat
          label={labels.cagr}
          value={metrics.cagr ? formatSignedPercent(metrics.cagr) : "—"}
          help={help.cagr}
          notes={<NotesFor run={run} codes={annualizedCodes} />}
        />
        <Stat
          label={labels.sharpe}
          value={metrics.sharpe ? formatDecimal(metrics.sharpe) : "—"}
          help={help.sharpe}
          notes={<NotesFor run={run} codes={annualizedCodes} />}
        />
        <Stat
          label={labels.exposure}
          value={formatPercent(metrics.exposure)}
          help={help.exposure}
        />
        <Stat
          label={labels.sessions}
          value={String(metrics.sessions)}
          help={help.sessions}
          notes={<NotesFor run={run} codes={sessionsCodes} />}
        />
        <Stat label={labels.fees} value={formatBRL(metrics.fees)} help={help.fees} />
        <Stat label={labels.taxes} value={formatBRL(metrics.taxes)} help={help.taxes} />
        <Stat label={labels.slippage} value={formatBRL(metrics.slippage)} help={help.slippage} />
      </div>
    </Panel>
  );
}

function OperationsTable({ run }: { run: BacktestRun }) {
  const strings = t.report.operationsTable;
  if (run.operations.length === 0) {
    return <p className="text-muted-foreground text-sm">{strings.empty}</p>;
  }
  return (
    <div className="@container/table">
      <table
        className="w-full text-left text-sm [&_td:not(:first-child)]:pl-3 [&_th:not(:first-child)]:pl-3"
        data-stacked=""
      >
        <thead>
          <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
            <th className="py-2 font-normal">{strings.columns.underlying}</th>
            <th className="py-2 font-normal">{strings.columns.openedAt}</th>
            <th className="py-2 font-normal">{strings.columns.closedAt}</th>
            <th className="py-2 text-right font-normal">{strings.columns.pnl}</th>
          </tr>
        </thead>
        <tbody>
          {run.operations.map((operation) => (
            <tr key={operation.id} className="border-line-soft border-b">
              <td className="py-2 font-mono uppercase" data-stack="title">
                {operation.underlying}
              </td>
              <td className="py-2 font-mono tabular-nums" data-label={strings.columns.openedAt}>
                {formatDate(sessionDateToDisplayDate(operation.openedAt))}
              </td>
              <td className="py-2 font-mono tabular-nums" data-label={strings.columns.closedAt}>
                {markedAtPeriodEnd(operation) ? (
                  <span className="text-muted-foreground font-sans">{strings.stillOpen}</span>
                ) : (
                  formatDate(sessionDateToDisplayDate(operation.closedAt))
                )}
              </td>
              <td
                data-label={strings.columns.pnl}
                className={`py-2 text-right font-mono whitespace-nowrap tabular-nums ${operation.pnl < 0 ? "text-down" : "text-up"}`}
              >
                {formatSignedBRL(operation.pnl)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {run.operations.some(markedAtPeriodEnd) ? (
        <p className="text-muted-foreground mt-2 text-xs">{strings.stillOpenNote}</p>
      ) : null}
    </div>
  );
}

function MissedEntries({ run }: { run: BacktestRun }) {
  const strings = t.report.missedEntries;
  if (run.missedEntries.length === 0) {
    return <p className="text-muted-foreground text-sm">{strings.empty}</p>;
  }
  return (
    <table className="w-full text-left text-sm [&_td:not(:first-child)]:pl-3 [&_th:not(:first-child)]:pl-3">
      <thead>
        <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
          <th className="py-2 font-normal">{strings.columns.ticker}</th>
          <th className="py-2 font-normal">{strings.columns.signalAt}</th>
          <th className="py-2 font-normal">{strings.columns.reason}</th>
        </tr>
      </thead>
      <tbody>
        {run.missedEntries.map((entry, index) => (
          <tr key={`${entry.ticker}-${String(index)}`} className="border-line-soft border-b">
            <td className="py-2 font-mono uppercase">{entry.ticker}</td>
            <td className="py-2 font-mono tabular-nums">
              {formatDateTime(new Date(entry.signalAt))}
            </td>
            <td className="py-2">{missedEntryReasonLabel[entry.reason]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LimitBreaches({ run }: { run: BacktestRun }) {
  const strings = t.report.limitBreaches;
  if (run.limitBreaches.length === 0) {
    return <p className="text-muted-foreground text-sm">{strings.empty}</p>;
  }
  return (
    <div className="@container/table">
      <table
        className="w-full text-left text-sm [&_td:not(:first-child)]:pl-3 [&_th:not(:first-child)]:pl-3"
        data-stacked=""
      >
        <thead>
          <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
            <th className="py-2 font-normal">{strings.columns.session}</th>
            <th className="py-2 font-normal">{strings.columns.ticker}</th>
            <th className="py-2 font-normal">{strings.columns.limit}</th>
          </tr>
        </thead>
        <tbody>
          {run.limitBreaches.map((breach, index) => (
            <tr key={`${breach.session}-${String(index)}`} className="border-line-soft border-b">
              <td className="py-2 font-mono tabular-nums" data-label={strings.columns.session}>
                {formatDate(sessionDateToDisplayDate(breach.session))}
              </td>
              <td className="py-2 font-mono uppercase" data-stack="title">
                {breach.ticker}
              </td>
              <td className="text-warning py-2" data-label={strings.columns.limit}>
                {riskLimitLabel[breach.limit]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Explanation({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground text-xs text-pretty">{children}</p>;
}

// Both empty is the common case: one short panel instead of two.
function EntriesAndLimits({ run }: { run: BacktestRun }) {
  const missed = t.report.missedEntries;
  const breaches = t.report.limitBreaches;
  const explanation =
    run.config.limits === "enforce" ? breaches.explanationEnforce : breaches.explanationWarn;
  const limits = <DeclaredLimits riskProfile={run.config.riskProfile} mode={run.config.limits} />;

  if (run.missedEntries.length === 0 && run.limitBreaches.length === 0) {
    return (
      <Panel title={`${missed.title} · ${breaches.title}`}>
        <Explanation>
          {missed.empty} {breaches.empty} {explanation}
        </Explanation>
        {limits}
        <NotesFor run={run} codes={limitBreachCodes} />
      </Panel>
    );
  }
  return (
    <>
      <Panel title={missed.title}>
        <Explanation>{missed.explanation}</Explanation>
        <MissedEntries run={run} />
      </Panel>
      <Panel title={breaches.title}>
        <Explanation>{explanation}</Explanation>
        {limits}
        <NotesFor run={run} codes={limitBreachCodes} />
        <LimitBreaches run={run} />
      </Panel>
    </>
  );
}

export function ReportPanel({
  run,
  cdi,
  aside,
}: {
  run: BacktestRun;
  cdi: Centavos[] | null;
  aside?: ReactNode;
}) {
  const returns = sessionReturns(run.config.initialCapital, run.equityCurve);
  const generalNotes = generalNotesFor(run);

  return (
    <div className="@container">
      <div className="grid items-start gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]">
        <div className="@container flex min-w-0 flex-col gap-[14px]">
          <Panel title={t.report.equityCurve}>
            <EquityCurveChart
              points={run.equityCurve}
              initialCapital={run.config.initialCapital}
              cdi={cdi}
            />
            <NotesFor run={run} codes={equityDrawdownCodes} />
          </Panel>
          <div className="grid gap-[14px] @min-[80rem]:grid-cols-2">
            <Panel title={t.report.drawdown} subtitle={t.report.drawdownBasis}>
              <DrawdownChart points={run.equityCurve} />
            </Panel>
            <Panel title={t.report.distribution} subtitle={t.report.distributionBasis}>
              <DistributionChart returns={returns} />
            </Panel>
          </div>
          <WalkForwardTable run={run} />

          <Panel title={t.report.operationsTable.title}>
            <OperationsTable run={run} />
          </Panel>

          <EntriesAndLimits run={run} />
        </div>
        <div className="flex min-w-0 flex-col gap-[14px]">
          <Metrics run={run} cdi={cdi} />
          {generalNotes.length > 0 ? (
            <Panel title={t.report.notes}>
              <ul className="text-muted-foreground flex flex-col gap-1 text-xs">
                {generalNotes.map((note, index) => (
                  <li key={`${note.code}-${String(index)}`}>{noteMessage(note.code)}</li>
                ))}
              </ul>
            </Panel>
          ) : null}
          {aside}
          <Panel title={t.report.provenance.title}>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
              <span>
                <span className="text-muted-foreground">{t.report.provenance.engineVersion}: </span>
                <span className="font-mono">{run.provenance.engineVersion}</span>
              </span>
              <span>
                <span className="text-muted-foreground">{t.report.provenance.dataVersion}: </span>
                <span className="font-mono tabular-nums">
                  {run.provenance.dataVersion
                    ? formatDateTime(new Date(run.provenance.dataVersion))
                    : t.report.provenance.dataVersionUnknown}
                </span>
              </span>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
