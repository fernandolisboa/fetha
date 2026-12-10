import { forexDefaults } from "@fetha/engine";
import { engine, MAX_FOREX_BACKTEST_BARS, type EngineErrorCode } from "@fetha/engine";
import type { DecimalString, ForexPair } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { readBetterAuthSecret } from "@/lib/secret-box";
import type { CurrentUser } from "@/modules/auth";

import { clampForexViewBars } from "./clamp-forex-view-bars";
import { earliestSessionAmong } from "./forex-calendar";
import {
  ForexBacktestSummariesRepository,
  type StoredForexBacktestSummary,
} from "./forex-backtest-summaries-repository";
import { toForexBacktestSummary } from "./forex-backtest-summary";
import { forexInstrumentFor } from "./forex-instrument";
import { loadForexView } from "./forex-view-loader";
import { activeSource, ForexRepository } from "./forex-repository";
import { pairHistory } from "./refresh-plan";
import { forexStrategyById } from "./strategy-catalog";
import { isCurrentForexSummary, planForexSummary } from "./summary-plan";

export const DEFAULT_SLIPPAGE_PIPS = forexDefaults.slippagePips as DecimalString;
const WALK_FORWARD_WINDOW_SESSIONS = 130;

export type ComputeForexSummaryResult =
  | { status: "ok"; summary: StoredForexBacktestSummary; recomputed: boolean }
  | { status: "unknown_strategy" }
  | { status: "not_ready" }
  | { status: "spread_missing" }
  | { status: "history_incomplete" }
  | { status: "engine_error"; code: EngineErrorCode; path: string | null };

// docs/adr/0090 sections 5, 10 and 11, and ADR-0089's "Left to #415": the seam the summary route
// (slice 2) calls. One catalog strategy and one pair for the session user: refuses
// `spread_missing` and `history_incomplete` before loading anything, reuses a current stored
// summary (section 10's "current"), otherwise runs a full-cache `runForexBacktest` with
// `walkForward: { windowSessions: 130 }` and stores the result. Never forwards an engine
// `message`: only `{ code, path }` reaches the caller, the message is logged here.
export async function computeForexSummary(
  user: CurrentUser,
  strategyId: string,
  pair: ForexPair,
  now: Date,
): Promise<ComputeForexSummaryResult> {
  const entry = forexStrategyById(strategyId);
  if (entry === null) return { status: "unknown_strategy" };

  const db = getDb();
  const repository = new ForexRepository(db, user);
  const settings = await repository.settings(readBetterAuthSecret());
  const source = activeSource(settings);
  if (source === null || !settings.pairs.includes(pair)) return { status: "not_ready" };

  const study = await repository.studySettings();
  if (study.capitalMinor === null) return { status: "not_ready" };

  const specs = await repository.specs();
  const spec = specs.find((candidate) => candidate.pair === pair) ?? null;
  const instrument = forexInstrumentFor(pair, study, spec);
  if (instrument.spreadPips === undefined) return { status: "spread_missing" };

  const [state] = await repository.pairStates(source, [pair]);
  if (state === undefined) return { status: "history_incomplete" };
  if (!pairHistory(state, now).complete) return { status: "history_incomplete" };

  const account = { currency: study.accountCurrency };
  const capitalMinor = study.capitalMinor;
  const fraction = study.riskFraction ?? entry.definition.sizing.fraction;
  const slippagePips = study.slippagePips ?? DEFAULT_SLIPPAGE_PIPS;

  const plan = planForexSummary({
    cachedFirst: state.oldestBar,
    cachedLast: state.latestBar,
    timeframe: entry.definition.timeframe,
    now,
    definition: entry.definition,
    fraction,
    settings: { source, account, capitalMinor, slippagePips, instrument },
  });
  if (plan === null) return { status: "history_incomplete" };

  const summariesRepository = new ForexBacktestSummariesRepository(db, user);
  const stored = await summariesRepository.read(strategyId, pair);
  if (
    stored !== null &&
    isCurrentForexSummary(
      {
        definitionDigest: stored.definitionDigest,
        settingsDigest: stored.settingsDigest,
        period: stored.summary.period,
      },
      plan,
    )
  ) {
    return { status: "ok", summary: stored, recomputed: false };
  }

  const loadedView = await loadForexView({
    repository,
    source,
    pair,
    timeframe: entry.definition.timeframe,
    accountCurrency: study.accountCurrency,
    userPairs: settings.pairs,
    until: now,
  });
  // ADR-0089's "Left to #415", "Clamp before calling": the bar query capped at
  // `MAX_FOREX_BACKTEST_BARS`, warm-up included, before the engine ever sees it. When the clamp
  // actually trims something, the period handed to the engine starts at the first bar the view
  // still carries, not at the plan's unclamped `from`: the stored summary's own period must
  // match what was really walked (#415's follow-up).
  const ownBeforeClamp = loadedView.candles.filter(
    (candle) => candle.ticker === pair && candle.timeframe === entry.definition.timeframe,
  ).length;
  const view = clampForexViewBars(
    loadedView,
    pair,
    entry.definition.timeframe,
    MAX_FOREX_BACKTEST_BARS,
  );
  const ownAfterClamp = view.candles.filter(
    (candle) => candle.ticker === pair && candle.timeframe === entry.definition.timeframe,
  );
  const clampedFrom =
    ownAfterClamp.length < ownBeforeClamp
      ? earliestSessionAmong(ownAfterClamp.map((candle) => candle.asOf))
      : null;
  const period =
    clampedFrom !== null && clampedFrom > plan.period.from
      ? { from: clampedFrom, to: plan.period.to }
      : plan.period;

  const run = await engine.runForexBacktest({
    view,
    config: {
      strategy: {
        id: strategyId,
        definition: { ...entry.definition, sizing: { ...entry.definition.sizing, fraction } },
      },
      instrument,
      account,
      period,
      initialCapital: capitalMinor,
      slippagePips,
      walkForward: { windowSessions: WALK_FORWARD_WINDOW_SESSIONS },
    },
  });
  if (!run.ok) {
    console.error("forex backtest summary refused by the engine", run.error);
    return {
      status: "engine_error",
      code: run.error.code,
      path: run.error.code === "invalid_input" ? run.error.path : null,
    };
  }

  const dataThrough = state.latestBar?.toISOString() ?? now.toISOString();
  const summary = toForexBacktestSummary(
    run.value,
    {
      capitalMinor,
      currency: study.accountCurrency,
      fraction,
      spreadPips: instrument.spreadPips,
      slippagePips,
      swapRatesGiven: instrument.swap !== undefined,
    },
    dataThrough,
  );

  const stored2 = await summariesRepository.upsert(
    {
      strategyId,
      pair,
      source,
      definitionDigest: plan.definitionDigest,
      settingsDigest: plan.settingsDigest,
      summary,
      engineVersion: engine.capabilities().engineVersion,
    },
    now,
  );
  return { status: "ok", summary: stored2, recomputed: true };
}
