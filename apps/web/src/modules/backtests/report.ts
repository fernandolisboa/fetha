import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import type { BacktestRun, SimulatedOperation } from "@fetha/engine";

import { formatPriceBRL, keepCurrencyTogether } from "@/lib/format/brl";
import { formatPercentColumn } from "@/lib/format/percent";

import { t } from "./strings";

// The exact opposite of the engine's settled operation (ADR-0013 "Equity and metrics"): its
// pnl is an unrealised gain or loss at the last known price, not money taken out.
export function markedAtPeriodEnd(operation: SimulatedOperation): boolean {
  return operation.status === "closed"
    ? operation.closeReason.kind === "period_end"
    : operation.residualSettledBy === "period_end";
}

// The engine stores a drawdown as a magnitude; on screen it is the loss it is.
export function formatDrawdown(magnitude: DecimalString): string {
  return formatPercentColumn(new Decimal(magnitude).neg().toFixed() as DecimalString);
}

function settled(run: BacktestRun): SimulatedOperation[] {
  return run.operations.filter((operation) => !markedAtPeriodEnd(operation));
}

export function winRateText(run: BacktestRun): string {
  const help = t.report.help.winRate;
  const closed = settled(run);
  if (run.metrics.winRate === null) {
    if (run.operations.length === 0) return help.noOperation;
    if (run.operations.length === 1) return help.oneStillOpen;
    return help.allStillOpen(run.operations.length);
  }
  const wins = closed.filter((operation) => operation.pnl > 0).length;
  return help.value(wins, closed.length);
}

export function profitFactorText(run: BacktestRun): string {
  const help = t.report.help.profitFactor;
  const { profitFactor } = run.metrics;
  if (profitFactor !== null) {
    return keepCurrencyTogether(help.value(formatPriceBRL(profitFactor)));
  }
  return settled(run).length === 0 ? help.noClosed : help.noLoss;
}

export function totalReturnText(run: BacktestRun): string {
  const help = t.report.help;
  return run.operations.some(markedAtPeriodEnd)
    ? `${help.totalReturn} ${help.totalReturnStillOpen}`
    : help.totalReturn;
}

export function cdiText(run: BacktestRun, value: string): string {
  const help = t.report.help;
  return run.notes.some((note) => note.code === "warm_up_sessions_excluded")
    ? `${help.cdi(value)} ${help.cdiWarmUp}`
    : help.cdi(value);
}
