import {
  forexStrategyDefinitionInputSchema,
  type DecimalString,
  type ForexAccount,
  type ForexInstrument,
  type ForexPair,
  type ForexTimeframe,
  type Instant,
  type MinorUnits,
  type SessionDate,
} from "@fetha/contracts";
import {
  engine,
  type DataWindow,
  type ForexMissedEntryReason,
  type ForexSimulatedOperation,
  type MarketView,
} from "@fetha/engine";

import { forexCandleSlots } from "./forex-calendar";
import { scoringDefinition, type ForexStrategySide, type SignalBarPin } from "./scoring-definition";
import type { ForexSource } from "./forex-types";

const DAY_MS = 24 * 60 * 60 * 1000;
const FOREX_CACHE_CAP_DAYS = 730;
function barsPerSession(timeframe: ForexTimeframe): number {
  switch (timeframe) {
    case "60m":
      return 24;
    case "240m":
      return 6;
    case "D1":
      return 1;
  }
}
const INSUFFICIENT_DATA_RETRY_SESSIONS = 5;

// The schema's own check constraint (`forex_idea_scores_unscorable_reason`) is generated from
// this list, like `close_reason` and `missed_reason` from the engine's own enums.
export const forexUnscorableReasons = [
  "pair_removed",
  "source_changed",
  "expired",
  "signal_bar_missing",
  "pin_collision",
  "invalid_stored_idea",
  "insufficient_data",
] as const;
export type UnscorableReason = (typeof forexUnscorableReasons)[number];

export type ScoreForexIdeaResult =
  | { kind: "closed"; operation: ForexSimulatedOperation }
  | { kind: "open" }
  | { kind: "not_filled"; reason: ForexMissedEntryReason }
  | { kind: "unscorable"; reason: UnscorableReason }
  | { kind: "wait" }
  | { kind: "insufficient_data"; needed: DataWindow };

// The idea's own stored snapshot (docs/adr/0090 section 12's `forex_ideas` columns, this slice's
// subset): everything a scoring run reads besides the cache.
export type StoredForexIdea = {
  definition: unknown;
  side: ForexStrategySide;
  pair: ForexPair;
  timeframe: ForexTimeframe;
  source: ForexSource;
  signalAt: Instant;
  account: ForexAccount;
  capitalMinor: MinorUnits;
  fraction: DecimalString;
  slippagePips: DecimalString;
  instrument: ForexInstrument;
};

export type ScoreForexIdeaInput = {
  idea: StoredForexIdea;
  view: MarketView;
  now: Instant;
  userPairs: readonly ForexPair[];
  activeSource: ForexSource | null;
  // Whether the pair's backfill has reached the 730-day cap or is exhausted (docs/adr/0090
  // section 4): tells a bar genuinely absent from the provider apart from one not fetched yet.
  historyComplete: boolean;
};

function isExpired(signalAt: Instant, now: Instant): boolean {
  return Date.parse(now) - Date.parse(signalAt) > FOREX_CACHE_CAP_DAYS * DAY_MS;
}

function pairCandlesOf(view: MarketView, idea: StoredForexIdea) {
  return view.candles
    .filter((candle) => candle.ticker === idea.pair && candle.timeframe === idea.timeframe)
    .sort((a, b) => Date.parse(a.asOf) - Date.parse(b.asOf));
}

function barOpenFor(timeframe: ForexTimeframe, signalAt: Instant): Instant | null {
  const slots = forexCandleSlots(
    new Date(Date.parse(signalAt) - DAY_MS),
    new Date(signalAt),
    timeframe,
  );
  return slots.find((slot) => slot.close === signalAt)?.open ?? null;
}

function sessionWindowEnd(signalAt: Instant, timeframe: ForexTimeframe, bars: number): Date {
  const sessions = Math.ceil(bars / barsPerSession(timeframe)) + 2;
  return new Date(Date.parse(signalAt) + (sessions * 1.6 + 5) * DAY_MS);
}

function minSession(a: string, b: string): string {
  return a < b ? a : b;
}

// Sessions strictly after `periodTo`'s own one, already closed by `now`: `forexCandleSlots`
// pads its result two days each side for its usual caller (a fetch window), so counting its raw
// length here would overstate how much time has actually passed by that same padding.
function sessionsElapsed(periodTo: SessionDate, now: Instant): number {
  if (Date.parse(now) <= Date.parse(periodTo)) return 0;
  return forexCandleSlots(new Date(periodTo), new Date(now), "D1").filter(
    (slot) => slot.session > periodTo && Date.parse(slot.close) <= Date.parse(now),
  ).length;
}

// docs/adr/0090 section 9: an idea is scored by one `runForexBacktest` over a definition derived
// from its own stored snapshot (`scoringDefinition`), the period running from the signal bar's
// session to the session of the bar that would fill its time exit, clamped to the newest cached
// session. The pre-run checks that need the user's current pairs, active source and the pair's
// cache reach take plain inputs so this stays a pure function over one call's worth of state.
export async function scoreForexIdea(input: ScoreForexIdeaInput): Promise<ScoreForexIdeaResult> {
  const { idea, view, now } = input;

  let definition;
  try {
    definition = forexStrategyDefinitionInputSchema.parse(idea.definition);
  } catch {
    return { kind: "unscorable", reason: "invalid_stored_idea" };
  }

  if (!input.userPairs.includes(idea.pair)) return { kind: "unscorable", reason: "pair_removed" };
  if (input.activeSource !== idea.source) return { kind: "unscorable", reason: "source_changed" };
  if (isExpired(idea.signalAt, now)) return { kind: "unscorable", reason: "expired" };

  const pairCandles = pairCandlesOf(view, idea);
  const signalCandle = pairCandles.find((candle) => candle.asOf === idea.signalAt);
  if (signalCandle === undefined) {
    const barOpen = barOpenFor(idea.timeframe, idea.signalAt);
    const oldestAsOf = pairCandles[0]?.asOf;
    const newestAsOf = pairCandles.at(-1)?.asOf;
    const reachedStart = barOpen !== null && oldestAsOf !== undefined && oldestAsOf <= barOpen;
    const reachedEnd = newestAsOf !== undefined && newestAsOf >= idea.signalAt;
    if (!reachedStart || !reachedEnd) return { kind: "wait" };
    return { kind: "unscorable", reason: "signal_bar_missing" };
  }

  const pin: SignalBarPin = {
    open: signalCandle.open,
    high: signalCandle.high,
    low: signalCandle.low,
    close: signalCandle.close,
  };
  let scoringDef;
  try {
    scoringDef = scoringDefinition(definition, idea.side, pin, idea.fraction);
  } catch {
    return { kind: "unscorable", reason: "invalid_stored_idea" };
  }
  const timeExit = scoringDef[idea.side]?.exit.find((rule) => rule.kind === "time");
  const timeLimitBars = timeExit?.kind === "time" ? timeExit.bars : 20;

  const windowEnd = sessionWindowEnd(idea.signalAt, idea.timeframe, timeLimitBars + 1);
  const slots = forexCandleSlots(new Date(idea.signalAt), windowEnd, idea.timeframe);
  const signalIndex = slots.findIndex((slot) => slot.close === idea.signalAt);
  const endSlot = slots[Math.min(signalIndex + timeLimitBars + 1, slots.length - 1)];
  const newestSession = pairCandles.at(-1)?.session ?? signalCandle.session;
  const timeLimitEndSession = endSlot === undefined ? newestSession : endSlot.session;
  const periodTo = minSession(timeLimitEndSession, newestSession);

  const run = await engine.runForexBacktest({
    view,
    config: {
      strategy: { id: "scoring", definition: scoringDef },
      instrument: idea.instrument,
      account: idea.account,
      period: { from: signalCandle.session, to: periodTo },
      initialCapital: idea.capitalMinor,
      slippagePips: idea.slippagePips,
      walkForward: null,
    },
  });

  if (!run.ok) {
    if (run.error.code === "insufficient_data") {
      const elapsed = sessionsElapsed(timeLimitEndSession, now);
      if (elapsed >= INSUFFICIENT_DATA_RETRY_SESSIONS) {
        return { kind: "unscorable", reason: "insufficient_data" };
      }
      return { kind: "insufficient_data", needed: run.error.needed };
    }
    return { kind: "unscorable", reason: "invalid_stored_idea" };
  }

  const { operations, missedEntries } = run.value;
  const operation = operations.find((candidate) => candidate.signalAt === idea.signalAt);
  if (operation !== undefined) {
    if (operation.closeReason !== "period_end") return { kind: "closed", operation };
    return { kind: "open" };
  }

  const missed = missedEntries.find((candidate) => candidate.signalAt === idea.signalAt);
  if (missed !== undefined) return { kind: "not_filled", reason: missed.reason };

  const signalledEarlier = [...operations, ...missedEntries].some(
    (candidate) => candidate.signalAt < idea.signalAt,
  );
  if (signalledEarlier) return { kind: "unscorable", reason: "pin_collision" };

  if (!input.historyComplete) return { kind: "wait" };
  return { kind: "unscorable", reason: "expired" };
}
