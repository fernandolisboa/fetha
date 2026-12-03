import type {
  DecimalString,
  ForexAccount,
  ForexInstrument,
  ForexPair,
  ForexStrategyDefinition,
  ForexTimeframe,
  Instant,
  MinorUnits,
  SessionDate,
} from "@fetha/contracts";
import {
  engine,
  type EngineErrorCode,
  type ForexEntrySignal,
  type ForexOperationPricing,
  type ForexSignalLevel,
  type MarketView,
  type Side,
} from "@fetha/engine";

import { applySignalLevel } from "./apply-signal-level";
import { forexCandleSlots, latestClosedForexSlot } from "./forex-calendar";

const DEFAULT_TIME_LIMIT_BARS = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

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

// The slot `barsAhead` bars after the slot closing at `signalAt`, for an idea's time limit end
// (docs/adr/0090 section 6): a generous calendar window around the signal bar, read once from
// the engine's own forex calendar.
function slotAfter(
  signalAt: Instant,
  timeframe: ForexTimeframe,
  barsAhead: number,
): { session: SessionDate; close: Instant } {
  const sessions = Math.ceil((barsAhead + 2) / barsPerSession(timeframe)) + 2;
  const to = new Date(Date.parse(signalAt) + sessions * 1.6 * DAY_MS + 5 * DAY_MS);
  const slots = forexCandleSlots(new Date(signalAt), to, timeframe);
  const index = slots.findIndex((slot) => slot.close === signalAt);
  if (index === -1) throw new Error(`slotAfter: ${signalAt} is not a slot close`);
  const slot = slots[Math.min(index + barsAhead, slots.length - 1)];
  if (slot === undefined) throw new Error(`slotAfter: no slot found after ${signalAt}`);
  return { session: slot.session, close: slot.close };
}

function sideKey(side: Side): "long" | "short" {
  return side === "buy" ? "long" : "short";
}

function timeLimitBarsOf(definition: ForexStrategyDefinition, side: Side): number {
  const own = definition[sideKey(side)]?.exit.find((rule) => rule.kind === "time");
  return own?.kind === "time" ? own.bars : DEFAULT_TIME_LIMIT_BARS;
}

export type ForexIdeaJob = {
  pair: ForexPair;
  strategyId: string;
  definition: ForexStrategyDefinition;
  timeframe: ForexTimeframe;
  // The whole cached series as a view (docs/adr/0090 section 5), or null for a pair never
  // fetched with the active source.
  view: MarketView | null;
  instrument: ForexInstrument;
  hasSpread: boolean;
  account: ForexAccount;
  capitalMinor: MinorUnits;
  riskFraction: DecimalString;
  slippagePips: DecimalString;
};

export type ForexIdeaTimeLimit = { bars: number; endSession: SessionDate; endAt: Instant };

export type ForexIdeaSignalBar = {
  open: DecimalString;
  high: DecimalString;
  low: DecimalString;
  close: DecimalString;
};

export type ForexIdeaFound = {
  kind: "idea";
  strategyId: string;
  pair: ForexPair;
  timeframe: ForexTimeframe;
  signal: ForexEntrySignal;
  pricing: ForexOperationPricing;
  signalBar: ForexIdeaSignalBar;
  timeLimit: ForexIdeaTimeLimit;
  slippagePips: DecimalString;
};

export type ForexIdeaOutcome =
  | ForexIdeaFound
  | { kind: "no_signal"; strategyId: string; pair: ForexPair }
  | { kind: "awaiting_data"; strategyId: string; pair: ForexPair }
  | { kind: "spread_missing"; strategyId: string; pair: ForexPair }
  | { kind: "no_room"; strategyId: string; pair: ForexPair }
  | {
      kind: "insufficient_data";
      strategyId: string;
      pair: ForexPair;
      needed: { instruments: ForexPair[] };
    }
  | {
      kind: "engine_error";
      strategyId: string;
      pair: ForexPair;
      code: EngineErrorCode;
      path: string | null;
    };

function newestCandleAt(
  view: MarketView,
  pair: ForexPair,
  timeframe: ForexTimeframe,
): Instant | null {
  const candles = view.candles.filter(
    (candle) => candle.ticker === pair && candle.timeframe === timeframe,
  );
  const first = candles[0];
  if (first === undefined) return null;
  return candles.reduce(
    (latest, candle) => (candle.asOf > latest ? candle.asOf : latest),
    first.asOf,
  );
}

function cutView(view: MarketView, until: Instant): MarketView {
  return { ...view, candles: view.candles.filter((candle) => candle.asOf <= until) };
}

function levelPrice(
  level: ForexSignalLevel,
  entry: DecimalString,
  side: Side,
  role: "stop" | "target",
): DecimalString {
  return level.kind === "level" ? level.price : applySignalLevel(entry, side, role, level.distance);
}

// docs/adr/0090 section 5 (step 2 "Ideas") and section 6: for one strategy on one pair, one
// signal run at the newest closed slot of its timeframe, priced at the signal bar. Pure: every
// input it needs (the view, the instrument, the account) is handed in by the caller, which owns
// the I/O (docs/adr/0090 section 11's view loader).
export async function findForexIdea(job: ForexIdeaJob, now: Instant): Promise<ForexIdeaOutcome> {
  const { strategyId, pair, timeframe } = job;
  if (!job.hasSpread) return { kind: "spread_missing", strategyId, pair };

  const newestClosedSlot = latestClosedForexSlot(new Date(now), timeframe);
  if (newestClosedSlot === null) return { kind: "awaiting_data", strategyId, pair };

  const view = job.view;
  if (view === null) return { kind: "awaiting_data", strategyId, pair };
  const newestCached = newestCandleAt(view, pair, timeframe);
  if (newestCached === null || newestCached < newestClosedSlot.close) {
    return { kind: "awaiting_data", strategyId, pair };
  }

  const run = await engine.runForexBacktest({
    view,
    config: {
      strategy: { id: strategyId, definition: job.definition },
      instrument: job.instrument,
      account: job.account,
      period: { from: newestClosedSlot.session, to: newestClosedSlot.session },
      initialCapital: job.capitalMinor,
      slippagePips: job.slippagePips,
      walkForward: null,
    },
  });
  if (!run.ok) {
    if (run.error.code === "insufficient_data") {
      return { kind: "insufficient_data", strategyId, pair, needed: run.error.needed };
    }
    return {
      kind: "engine_error",
      strategyId,
      pair,
      code: run.error.code,
      path: run.error.code === "invalid_input" ? run.error.path : null,
    };
  }

  const signal = run.value.signalAtEnd;
  if (signal === null || signal.at !== newestClosedSlot.close) {
    return { kind: "no_signal", strategyId, pair };
  }

  const signalCandle = view.candles.find(
    (candle) =>
      candle.ticker === pair && candle.timeframe === timeframe && candle.asOf === signal.at,
  );
  if (signalCandle === undefined) return { kind: "awaiting_data", strategyId, pair };

  const entry = signalCandle.close;
  const stop = levelPrice(signal.stop, entry, signal.side, "stop");
  const target =
    signal.target === null ? undefined : levelPrice(signal.target, entry, signal.side, "target");

  const priced = await engine.priceForexOperation({
    view: cutView(view, signal.at),
    at: signal.at,
    account: job.account,
    instrument: job.instrument,
    side: signal.side,
    size: { kind: "fixed_risk", fraction: job.riskFraction, capital: job.capitalMinor },
    entry,
    stop,
    ...(target === undefined ? {} : { target }),
  });
  if (!priced.ok) {
    if (priced.error.code === "insufficient_data") {
      return { kind: "insufficient_data", strategyId, pair, needed: priced.error.needed };
    }
    if (
      priced.error.code === "invalid_input" &&
      (priced.error.path === "stop" || priced.error.path === "target")
    ) {
      return { kind: "no_room", strategyId, pair };
    }
    return {
      kind: "engine_error",
      strategyId,
      pair,
      code: priced.error.code,
      path: priced.error.code === "invalid_input" ? priced.error.path : null,
    };
  }

  const bars = timeLimitBarsOf(job.definition, signal.side);
  const end = slotAfter(signal.at, timeframe, bars);

  return {
    kind: "idea",
    strategyId,
    pair,
    timeframe,
    signal,
    pricing: priced.value,
    signalBar: {
      open: signalCandle.open,
      high: signalCandle.high,
      low: signalCandle.low,
      close: signalCandle.close,
    },
    timeLimit: { bars, endSession: end.session, endAt: end.close },
    slippagePips: job.slippagePips,
  };
}

export async function findForexIdeas(
  jobs: readonly ForexIdeaJob[],
  now: Instant,
): Promise<ForexIdeaOutcome[]> {
  return Promise.all(jobs.map((job) => findForexIdea(job, now)));
}
