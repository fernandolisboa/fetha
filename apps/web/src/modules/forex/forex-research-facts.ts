import type { AnalysisFact, AnalysisFacts, ForexBacktestSummary } from "@fetha/contracts";
import { MAX_FOREX_RESEARCH_IDEAS_SENT } from "@fetha/contracts";
import type { ForexBacktestMetrics } from "@fetha/engine";

import { formatDecimal } from "@/lib/format/decimal";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatPercent } from "@/lib/format/percent";

import { formatForexMoney, formatPips } from "./format";
import { forexRecordRows } from "./forex-record-model";
import type { ForexIdeaRecordRow, StoredForexIdeaRow } from "./forex-ideas-repository";
import { brlFromSnapshot, cardModelFor, storedIdeaToFound } from "./forex-ideas-view";
import { forexPairLabel } from "./forex-types";
import type { ForexPairReading } from "./pair-reading";
import { type ExitText, forexRulesText, type RuleLine } from "./rule-text";
import { forexStrategyById } from "./strategy-catalog";
import { t } from "./strings";

const c = t.card;

// The whole of one idea's facts input, already loaded and cut at its own signal bar by the
// loader below (docs/adr/0090 section 14): nothing here does any I/O.
export interface ForexResearchIdeaFactsInput {
  idea: StoredForexIdeaRow;
  // The pair's reading (`pair-reading.ts`), computed on bars up to the signal bar only; `null`
  // when the view did not reach that far.
  reading: ForexPairReading | null;
  // The strategy's stored summary on this pair, as the loader found it (whatever its
  // `dataThrough`); this module itself drops it to `null` unless `dataThrough` is at or before
  // the idea's own signal bar (docs/adr/0090 section 14).
  summary: ForexBacktestSummary | null;
  // This strategy's record, from score rows scored at or before the idea's own `signal_at`.
  record: readonly ForexIdeaRecordRow[];
}

export interface ForexResearchFactsInput {
  ideas: readonly ForexResearchIdeaFactsInput[];
}

function ruleLineText(line: RuleLine): string {
  return line.depth === 0 ? line.text : `${"  ".repeat(line.depth)}${line.text}`;
}

function exitFacts(exit: ExitText): AnalysisFact {
  return { text: exit.text, lines: exit.lines.map(ruleLineText) };
}

function readingFacts(reading: ForexPairReading | null): AnalysisFact {
  if (reading === null) return null;
  return {
    trend: reading.trend.label,
    momentum: reading.momentum.label,
    atrPips: reading.atrPips === null ? null : formatPips(reading.atrPips),
  };
}

const MAX_WALK_FORWARD_WINDOWS_SENT = 12;

function metricsFacts(metrics: ForexBacktestMetrics): AnalysisFacts {
  return {
    sessions: String(metrics.sessions),
    operations: String(metrics.operations),
    totalReturn: formatPercent(metrics.totalReturn),
    cagr: metrics.cagr === null ? null : formatPercent(metrics.cagr),
    maxDrawdown: formatPercent(metrics.maxDrawdown),
    sharpe: metrics.sharpe === null ? null : formatDecimal(metrics.sharpe, 2),
    winRate: metrics.winRate === null ? null : formatPercent(metrics.winRate),
    profitFactor: metrics.profitFactor === null ? null : formatDecimal(metrics.profitFactor, 2),
    exposure: formatPercent(metrics.exposure),
    stopOuts: String(metrics.stopOuts),
    spread: formatForexMoney(metrics.spread.minorUnits, metrics.spread.currency),
    slippage: formatForexMoney(metrics.slippage.minorUnits, metrics.slippage.currency),
    swap: formatForexMoney(metrics.swap.minorUnits, metrics.swap.currency),
  };
}

// docs/adr/0090 section 14: metrics, walk-forward windows, counts and note codes only. The
// summary's `config` (capital, fraction, spread, slippage settings) is never sent.
function backtestSummaryFacts(summary: ForexBacktestSummary): AnalysisFacts {
  return {
    metrics: metricsFacts(summary.metrics),
    walkForward: summary.walkForward.slice(-MAX_WALK_FORWARD_WINDOWS_SENT).map((window) => ({
      from: formatSessionDate(window.from),
      to: formatSessionDate(window.to),
      metrics: metricsFacts(window.metrics),
    })),
    counts: {
      operations: String(summary.operations),
      missedEntries: String(summary.missedEntries),
    },
    notes: [...new Set(summary.notes)],
  };
}

// docs/adr/0090 section 14: the backtest summary only when its `dataThrough` is at or before the
// idea's own signal bar (`signalAt` is that bar's close, section 6), else `null`: a summary the
// provider has moved past the signal bar would read later bars than the idea's own card did.
function usableSummary(
  summary: ForexBacktestSummary | null,
  signalAt: StoredForexIdeaRow["signalAt"],
): AnalysisFact {
  if (summary === null) return null;
  if (Date.parse(summary.dataThrough) > Date.parse(signalAt)) return null;
  return backtestSummaryFacts(summary);
}

function recordFacts(rows: readonly ForexIdeaRecordRow[], strategyId: string): AnalysisFact {
  const display = forexRecordRows(rows, strategyId);
  if (display.length === 0) return null;
  return display.map((row) => ({
    currency: row.currency,
    scored: String(row.scored),
    notFilled: String(row.notFilled),
    unscorable: String(row.unscorable),
    byReason: row.byReason.map((reason) => ({ label: reason.label, count: String(reason.count) })),
    pnlSum: row.pnlSum,
    pnlAverage: row.pnlAverage,
  }));
}

// docs/adr/0090 section 14: one idea's facts, display strings only, built from already-loaded
// data and cut at its own signal bar. Never sent: the capital, the risk fraction, slippage, any
// BRL figure, any id (idea, user or request), or any text the user wrote.
function ideaFacts(input: ForexResearchIdeaFactsInput): AnalysisFacts | null {
  const { idea } = input;
  const catalog = forexStrategyById(idea.strategyId);
  if (catalog === null) return null;
  const card = cardModelFor(storedIdeaToFound(idea), brlFromSnapshot(idea));
  if (card === null) return null;
  const rules = forexRulesText(catalog.definition);

  return {
    pair: forexPairLabel(idea.pair),
    side: idea.side,
    timeframe: c.timeframeWord[idea.timeframe],
    strategyId: idea.strategyId,
    strategyName: catalog.definition.name,
    evidence: t.strategyPage.evidence[catalog.evidence],
    signalSession: formatSessionDate(idea.signalSession),
    rules: {
      sizing: rules.sizing,
      sides: rules.sides.map((side) => ({
        side: side.side,
        entry: side.entry.map(ruleLineText),
        exits: side.exits.map(exitFacts),
      })),
    },
    indicators: card.details.indicators,
    figures: card.figures,
    levels: card.levels,
    size: card.size,
    costs: {
      spread: card.costs.spread,
      swapPerNight: card.costs.swapPerNight,
      timeLimitLabel: card.costs.timeLimitLabel,
      timeLimitDate: card.costs.timeLimitDate,
    },
    notes: card.details.notes,
    reading: readingFacts(input.reading),
    backtestSummary: usableSummary(input.summary, idea.signalAt),
    record: recordFacts(input.record, idea.strategyId),
  };
}

export interface ForexResearchFactsResult {
  facts: AnalysisFacts;
  // The idea ids behind `facts.ideas`, in the same order and count (docs/adr/0090 section 14):
  // the single source of which input became which position, so a future null in `ideaFacts`
  // cannot shift `facts.ideas` out of step with a separately computed id list.
  ideaIds: readonly string[];
}

// docs/adr/0090 section 14: the facts of a forex research, one entry per idea sent, in the order
// given, at most `MAX_FOREX_RESEARCH_IDEAS_SENT`. Every leaf is a display string already cut at
// the idea's own signal bar; a test asserts none of it is the user's money, risk setting or any id.
export function forexResearchFacts(input: ForexResearchFactsInput): ForexResearchFactsResult {
  const entries = input.ideas.slice(0, MAX_FOREX_RESEARCH_IDEAS_SENT).flatMap((entry) => {
    const facts = ideaFacts(entry);
    return facts === null ? [] : [{ facts, ideaId: entry.idea.id }];
  });
  return {
    facts: { ideas: entries.map((entry) => entry.facts) },
    ideaIds: entries.map((entry) => entry.ideaId),
  };
}
