import Decimal from "decimal.js";
import type { SessionDate } from "@fetha/contracts";
import { noteCodes, type AccountMoney, type Note, type Result } from "../../api";
import { ZERO_RATIO } from "../decimal";
import type { ProvenanceBase } from "../provenance";
import { forexSessionsInRange } from "./calendar";
import { referencedInstruments } from "./conversion";
import {
  computeForexMetrics,
  computeForexWalkForward,
  withDrawdowns,
  type ForexCurveSession,
} from "./forex-backtest-metrics";
import {
  forexBacktestNoteCodes,
  type ForexBacktestConfig,
  type ForexBacktestNote,
  type ForexBacktestRun,
  type RunForexBacktestInput,
} from "./forex-backtest-types";
import { SWAP_NOT_MODELED_NOTE } from "./forex-notes";
import { periodEnd, runForexBacktest, type ForexBarLoop } from "./run-forex-backtest";
import { forexTruncation } from "./shared";

const COSTS_SIMPLIFIED_NOTE: ForexBacktestNote = {
  code: "forex_costs_simplified",
  message:
    "no commission and no tax are charged, and swap ignores value-date holidays and T+1 pairs",
};

const RISK_FREE_RATE_DEFAULTED_NOTE: Note = {
  code: "risk_free_rate_defaulted",
  message: "no risk-free rate in the account currency reaches the engine; sharpe uses zero",
};

// The order `orderedNotes` gives once section 10's codes are appended to `noteCodes`.
const NOTE_ORDER: readonly string[] = [...noteCodes, ...forexBacktestNoteCodes];

// ADR-0089 section 9, "The curve": one point per rule session of the period. A session with a
// bar takes the mark at its last bar's close; one without is carried from the previous point
// (`initialCapital` before the first), at the session's close by the rule. Sessions before the
// first tradable bar's session are warm-up; observed ones are the post-warm-up sessions with a bar.
function curveOf(loop: ForexBarLoop, config: ForexBacktestConfig): ForexCurveSession[] {
  const lastMarks = new Map(loop.marks.map((mark) => [mark.session, mark]));
  const capital: AccountMoney = {
    currency: config.account.currency,
    minorUnits: config.initialCapital,
  };
  let previous = { equity: capital, cash: capital, held: false };
  const firstTradable = loop.firstTradableSession;
  const sessions = forexSessionsInRange(config.period.from, config.period.to).map(
    (session): ForexCurveSession => {
      const mark = lastMarks.get(session.date);
      if (mark) previous = mark;
      const postWarmUp = firstTradable !== null && session.date >= firstTradable;
      return {
        point: {
          session: session.date,
          at: mark ? mark.at : session.close,
          equity: previous.equity,
          cash: previous.cash,
          drawdown: ZERO_RATIO,
        },
        held: previous.held,
        observed: postWarmUp && mark !== undefined,
        postWarmUp,
      };
    },
  );
  return withDrawdowns(sessions, new Decimal(config.initialCapital));
}

function warmUpNote(count: number, firstTradable: SessionDate | null): Note {
  return {
    code: "warm_up_sessions_excluded",
    message:
      firstTradable === null
        ? `all ${String(count)} session(s) in the run fell inside the warm-up window; the strategy never had enough history to evaluate`
        : `${String(count)} leading session(s) excluded from metrics: the strategy lacked enough history to evaluate; first tradable session ${firstTradable}`,
  };
}

// ADR-0089 section 10.
function runNotes(
  loop: ForexBarLoop,
  config: ForexBacktestConfig,
  sessions: readonly ForexCurveSession[],
  metricsNotes: readonly Note[],
): ForexBacktestNote[] {
  const notes: ForexBacktestNote[] = [
    COSTS_SIMPLIFIED_NOTE,
    RISK_FREE_RATE_DEFAULTED_NOTE,
    ...metricsNotes,
    ...loop.notes,
  ];
  if (!config.instrument.swap) notes.push(SWAP_NOT_MODELED_NOTE);
  const warmUp = sessions.filter((session) => !session.postWarmUp).length;
  if (warmUp > 0) notes.push(warmUpNote(warmUp, loop.firstTradableSession));
  if (loop.intrabarStopAssumedBars > 0) {
    notes.push({
      code: "intrabar_stop_assumed",
      message: `${String(loop.intrabarStopAssumedBars)} bar(s) reached both the stop and the target; the stop was assumed to come first`,
    });
  }
  if (loop.swapBookingsRoundedToZero > 0) {
    notes.push({
      code: "swap_rounded_to_zero",
      message: `${String(loop.swapBookingsRoundedToZero)} rollover booking(s) rounded to zero minor units`,
    });
  }
  if (loop.missingBars > 0) {
    notes.push({
      code: "missing_bars",
      message: `${String(loop.missingBars)} ${config.strategy.definition.timeframe} slot(s) between the period's first and last bar have no bar; an order waiting on one filled at the next bar present`,
    });
  }
  if (loop.negativeCash) {
    notes.push({
      code: "negative_cash",
      message: "cash went below zero after an exit; the run went on with it",
    });
  }
  return notes.sort((a, b) => NOTE_ORDER.indexOf(a.code) - NOTE_ORDER.indexOf(b.code));
}

// ADR-0089 sections 5 to 10: the loop, then the curve, the metrics over its two domains, the
// walk-forward windows, the notes and the provenance.
export function computeForexBacktestRun(
  input: RunForexBacktestInput,
  provenanceBase: ProvenanceBase,
): Result<ForexBacktestRun> {
  const loop = runForexBacktest(input);
  if (!loop.ok) return loop;
  const { config, view } = input;
  const currency = config.account.currency;
  const initialCapital = new Decimal(config.initialCapital);
  const sessions = curveOf(loop.value, config);
  const computed = computeForexMetrics({
    sessions,
    baseline: initialCapital,
    operations: loop.value.operations,
    currency,
  });
  if (!computed.ok) return computed;
  let walkForward: ForexBacktestRun["walkForward"] = null;
  if (config.walkForward) {
    const windows = computeForexWalkForward({
      windowSessions: config.walkForward.windowSessions,
      sessions,
      initialCapital,
      operations: loop.value.operations,
      currency,
    });
    if (!windows.ok) return windows;
    walkForward = windows.value;
  }
  const referenced = referencedInstruments([config.instrument.pair], currency);
  return {
    ok: true,
    value: {
      config,
      operations: loop.value.operations,
      missedEntries: loop.value.missedEntries,
      equityCurve: sessions.map((session) => session.point),
      metrics: computed.value.metrics,
      walkForward,
      signalAtEnd: loop.value.signalAtEnd,
      notes: runNotes(loop.value, config, sessions, computed.value.notes),
      provenance: {
        ...provenanceBase,
        truncated: forexTruncation(view, referenced, periodEnd(config.period.to)),
      },
    },
  };
}
