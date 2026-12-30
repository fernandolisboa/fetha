import type {
  ForexAccountCurrency,
  ForexBacktestSummary,
  ForexStrategyDefinition,
} from "@fetha/contracts";

import { formatDateTime, formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercentColumn } from "@/lib/format/percent";

import type { ForexSummaryEntry, ForexSummaryStatus } from "./queries";
import { formatForexMoney } from "./format";
import { forexPairLabel, type ForexPair } from "./forex-types";
import { forexStrategyById } from "./strategy-catalog";
import { t } from "./strings";

const s = t.summaries;

function periodLabel(from: string, to: string): string {
  return `${formatSessionDate(from)} ${s.periodJoin} ${formatSessionDate(to)}`;
}

export type ForexSummaryWindowModel = {
  period: string;
  totalReturn: string;
  maxDrawdown: string;
  operations: number;
};

// docs/adr/0090 section 10: "The report states its basis" and the figures the card and the
// strategy page both show, every one read from `ForexBacktestSummary` (never recomputed).
export type ForexSummaryFigures = {
  period: string;
  dataThrough: string;
  totalReturn: string;
  cagr: string | null;
  maxDrawdown: string;
  sharpe: string | null;
  winRate: string | null;
  operations: number;
  stopOuts: number;
  costs: { spread: string; slippage: string; swap: string | null };
  basisLine: string;
  windows: ForexSummaryWindowModel[];
  notes: string[];
};

function metricsFigures(
  metrics: ForexBacktestSummary["metrics"],
  currency: ForexAccountCurrency,
  swapRatesGiven: boolean,
): Pick<
  ForexSummaryFigures,
  | "totalReturn"
  | "cagr"
  | "maxDrawdown"
  | "sharpe"
  | "winRate"
  | "operations"
  | "stopOuts"
  | "costs"
> {
  return {
    totalReturn: formatPercentColumn(metrics.totalReturn),
    cagr: metrics.cagr === null ? null : formatPercentColumn(metrics.cagr),
    maxDrawdown: formatPercentColumn(metrics.maxDrawdown),
    sharpe: metrics.sharpe === null ? null : formatDecimal(metrics.sharpe, 2),
    winRate: metrics.winRate === null ? null : formatPercentColumn(metrics.winRate),
    operations: metrics.operations,
    stopOuts: metrics.stopOuts,
    costs: {
      spread: formatForexMoney(metrics.spread.minorUnits, currency),
      slippage: formatForexMoney(metrics.slippage.minorUnits, currency),
      swap: swapRatesGiven ? formatForexMoney(metrics.swap.minorUnits, currency) : null,
    },
  };
}

// docs/adr/0090 section 10, "The report states its basis": the material note codes a card or the
// strategy page can show under the basis line, fixed copy only, never the engine's own message
// (`toForexBacktestSummary` already strips it). An unmapped code (every other one `noteCodes`
// allows, and any future one) is dropped rather than shown raw.
export function forexSummaryNoteLines(notes: readonly string[]): string[] {
  return notes.flatMap((code) => {
    const line = (s.notes as Record<string, string | undefined>)[code];
    return line === undefined ? [] : [line];
  });
}

// docs/adr/0090 section 10: every figure on the card's section 7 and on the strategy page's
// summary table, read field by field from the stored envelope. The web formats, it does not
// compute (`idea-card-model.test.ts`'s own rule, mirrored here). The swap total is a fabricated
// zero without swap rates (a Twelve Data user has none): `costs.swap` is null then, and the card
// shows `s.figures.swapNotModeled` instead of a total.
export function forexSummaryFigures(summary: ForexBacktestSummary): ForexSummaryFigures {
  return {
    period: periodLabel(summary.period.from, summary.period.to),
    dataThrough: formatDateTime(new Date(summary.dataThrough)),
    ...metricsFigures(summary.metrics, summary.config.currency, summary.config.swapRatesGiven),
    basisLine: s.basisLine,
    windows: summary.walkForward.map((window) => ({
      period: periodLabel(window.from, window.to),
      totalReturn: formatPercentColumn(window.metrics.totalReturn),
      maxDrawdown: formatPercentColumn(window.metrics.maxDrawdown),
      operations: window.metrics.operations,
    })),
    notes: forexSummaryNoteLines(summary.notes),
  };
}

// docs/adr/0090 section 10: "As ideias deste histórico saem em até 20 barras..." only when the
// strategy has no time exit of its own (the scoring definition's own rule, `scoring-definition.ts`).
export function forexStrategyHasOwnTimeExit(definition: ForexStrategyDefinition): boolean {
  const sides = [definition.long, definition.short];
  return sides.some((side) => side?.exit.some((rule) => rule.kind === "time") ?? false);
}

export type ForexSummaryCardState =
  | { kind: "none" }
  | { kind: "pending_history" }
  | { kind: "queued" }
  | { kind: "computing" }
  | {
      kind: "ready";
      figures: ForexSummaryFigures;
      stale: boolean;
      recalcFailed: string | null;
      timeExitNote: string | null;
    }
  | { kind: "failed"; message: string };

export type ForexSummaryClientState = {
  inFlight: boolean;
  failed: boolean;
  message: string | null;
};

// docs/adr/0090 section 10: the card's section 7, combining the server's own read of readiness
// and staleness (`ForexSummaryStatus`, `queries.ts`) with the client orchestrator's own queue
// position for a summary still missing (section 5, step 3). Every number inside `ready` still
// comes from `forexSummaryFigures`, never computed here.
//
// `client` is null when the recommendations loop is not actually running for this card (page
// open runs sync only, with no summaries step): a "missing" summary then shows nothing pending
// rather than a permanent, misleading "queued". A card already holding a stored summary
// ("current"/"stale") always keeps showing it; `stale` (the "recalculando…" badge) is true only
// while this exact card is the one the loop is recomputing right now, and a failed recompute
// adds `recalcFailed` beside the stored figures instead of hiding them — `failed` alone is only
// for a card with no stored summary to fall back on.
export function forexSummaryCardState(
  status: ForexSummaryStatus,
  hasOwnTimeExit: boolean,
  client: ForexSummaryClientState | null,
): ForexSummaryCardState {
  if (status.kind === "current" || status.kind === "stale") {
    return {
      kind: "ready",
      figures: forexSummaryFigures(status.summary.summary),
      stale: client?.inFlight ?? false,
      recalcFailed: client?.failed ? (client.message ?? s.failed) : null,
      timeExitNote: hasOwnTimeExit ? null : s.timeExitNote,
    };
  }
  if (client?.failed) return { kind: "failed", message: client.message ?? s.failed };
  switch (status.kind) {
    case "not_ready":
    case "spread_missing":
      return { kind: "none" };
    case "history_incomplete":
      return { kind: "pending_history" };
    case "missing":
      if (client === null) return { kind: "none" };
      return client.inFlight ? { kind: "computing" } : { kind: "queued" };
  }
}

export function needsForexSummaryRequest(status: ForexSummaryStatus): boolean {
  return status.kind === "missing" || status.kind === "stale";
}

// docs/adr/0090 section 5, "When it stops early": the summaries rate limit names what is left,
// "<strategy> · <pair>" joined with the same "e"/"and" word the sync's own stopped-early copy
// uses (`t.screen.and`).
export function forexSummaryItemsLabel(
  items: readonly { strategyId: string; pair: ForexPair }[],
): string {
  const labels = items.map((item) => {
    const entry = forexStrategyById(item.strategyId);
    const name = entry?.definition.name ?? item.strategyId;
    return `${name} · ${forexPairLabel(item.pair)}`;
  });
  if (labels.length <= 1) return labels.join("");
  const last = labels.at(-1);
  return `${labels.slice(0, -1).join(", ")} ${t.screen.and} ${last ?? ""}`;
}

export function forexSummaryQueueFrom(
  entries: readonly ForexSummaryEntry[],
): { strategyId: string; pair: ForexSummaryEntry["pair"] }[] {
  const seen = new Set<string>();
  const queue: { strategyId: string; pair: ForexSummaryEntry["pair"] }[] = [];
  for (const entry of entries) {
    if (!needsForexSummaryRequest(entry.status)) continue;
    const key = `${entry.strategyId}\u0000${entry.pair}`;
    if (seen.has(key)) continue;
    seen.add(key);
    queue.push({ strategyId: entry.strategyId, pair: entry.pair });
  }
  return queue;
}
