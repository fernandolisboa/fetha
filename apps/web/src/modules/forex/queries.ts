import { cache } from "react";
import type { DecimalString } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { readBetterAuthSecret } from "@/lib/secret-box";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import { forCurrentUser } from "@/modules/auth";
import { recordAccess } from "@/modules/audit";

import { barsOf } from "./forex-bars";
import { DEFAULT_SLIPPAGE_PIPS } from "./compute-forex-summary";
import {
  ForexBacktestSummariesRepository,
  type StoredForexBacktestSummary,
} from "./forex-backtest-summaries-repository";
import {
  ForexIdeasRepository,
  type ForexGroupRecordRow,
  type ForexIdeaRecordRow,
} from "./forex-ideas-repository";
import type { ForexOpenIdeaEntry } from "./forex-ideas-order";
import {
  barsOpenSince,
  brlFromSnapshot,
  cardModelFor,
  storedIdeaToFound,
} from "./forex-ideas-view";
import { forexInstrumentFor } from "./forex-instrument";
import { forexNow } from "./forex-now";
import { forexDeskViews } from "./forex-view";
import {
  activeSource,
  ForexRepository,
  type ForexPlacement,
  type ForexSettingsState,
  type PairCoverage,
} from "./forex-repository";
import type {
  ForexBar,
  ForexInstrumentSpec,
  ForexPair,
  ForexSource,
  ForexTimeframe,
} from "./forex-types";
import { defaultPipSize, readForexPair, type ForexPairReading } from "./pair-reading";
import { forexPairQuote, type ForexPairQuote } from "./pair-row";
import { pairHistory, type PairHistory } from "./refresh-plan";
import { oandaSpreadHint, type SpreadHint } from "./spread-hint";
import { forexStrategyById } from "./strategy-catalog";
import { isCurrentForexSummary, planForexSummary } from "./summary-plan";
import type { ForexStudySettings } from "./study-settings";

export interface ForexSettingsView extends ForexSettingsState {
  source: ForexSource | null;
  coverage: PairCoverage[];
  creditsToday: number | null;
  study: ForexStudySettings;
}

export const getMyForexSettings = cache(async (): Promise<ForexSettingsView> => {
  const repository = await forCurrentUser(getDb(), ForexRepository);
  const settings = await repository.settings(readBetterAuthSecret());
  const source = activeSource(settings);
  const [coverage, creditsToday, study] = await Promise.all([
    source === null ? Promise.resolve([]) : repository.coverage(source),
    settings.twelveData.configured
      ? repository.creditsUsedToday("twelve_data", await forexNow())
      : Promise.resolve(null),
    repository.studySettings(),
  ]);
  return { ...settings, source, coverage, creditsToday, study };
});

export const getMyForexPlacement = cache(async (): Promise<ForexPlacement> => {
  const repository = await forCurrentUser(getDb(), ForexRepository);
  return repository.placement();
});

// The forex module is on only while the key it reads with is saved and still opens.
export async function isForexEnabled(): Promise<boolean> {
  const settings = await getMyForexSettings();
  if (settings.source === null) return false;
  return settings.source === "oanda" ? settings.oanda.readable : settings.twelveData.readable;
}

// For computations only (signals, levels, sizes): whichever source is active.
export async function getMyForexBars(
  pair: ForexPair,
  timeframe: ForexTimeframe,
): Promise<{ source: ForexSource; bars: ForexBar[] } | null> {
  const settings = await getMyForexSettings();
  if (settings.source === null) return null;
  const repository = await forCurrentUser(getDb(), ForexRepository);
  const hourly = await repository.hourlyBars(settings.source, pair);
  return { source: settings.source, bars: barsOf(hourly, timeframe) };
}

// For a chart: only bars from OANDA. Twelve Data's free plan is licensed for internal,
// non-display use, so its bars are never drawn (owner's decision on #412, docs/adr/0084).
export async function getMyForexChartBars(
  pair: ForexPair,
  timeframe: ForexTimeframe,
): Promise<ForexBar[] | null> {
  const data = await getMyForexBars(pair, timeframe);
  return data?.source === "oanda" ? data.bars : null;
}

export async function getMyForexInstrumentSpecs(): Promise<ForexInstrumentSpec[]> {
  const repository = await forCurrentUser(getDb(), ForexRepository);
  return repository.specs();
}

export interface ForexDeskPair {
  pair: ForexPair;
  pipSize: DecimalString;
  hasBars: boolean;
  history: PairHistory;
  quote: ForexPairQuote | null;
  reading: ForexPairReading | null;
  spreadHint: SpreadHint | null;
}

export interface ForexDesk {
  settings: ForexSettingsView;
  pairs: ForexDeskPair[];
}

// The desk at `/forex` (docs/adr/0090 section 2): per pair its newest close, the reading on its
// D1 bars and, for OANDA, the spread its newest bid/ask reads, all from the user's own cache.
export async function getMyForexDesk(): Promise<ForexDesk> {
  const settings = await getMyForexSettings();
  const source = settings.source;
  if (source === null) return { settings, pairs: [] };
  const repository = await forCurrentUser(getDb(), ForexRepository);
  const now = await forexNow();
  const [states, specs] = await Promise.all([
    repository.pairStates(source, settings.pairs),
    repository.specs(),
  ]);
  const hourly = new Map(
    await Promise.all(
      settings.pairs.map(
        async (pair) => [pair, await repository.hourlyBars(source, pair)] as const,
      ),
    ),
  );
  const views = forexDeskViews({
    pairs: settings.pairs,
    until: now,
    source,
    accountCurrency: settings.study.accountCurrency,
    hourly,
  });
  const pairs = await Promise.all(
    settings.pairs.map(async (pair, index): Promise<ForexDeskPair> => {
      const bars = hourly.get(pair) ?? [];
      const spec = specs.find((candidate) => candidate.pair === pair) ?? null;
      const instrument = forexInstrumentFor(pair, settings.study, spec);
      const state = states[index] ?? { pair, latestBar: null, oldestBar: null, exhausted: false };
      const view = views.get(pair);
      const [reading, spreadHint] = await Promise.all([
        bars.length === 0 || view === undefined ? null : readForexPair(view, instrument, now),
        source === "oanda" ? oandaSpreadHint(pair, bars, instrument) : null,
      ]);
      return {
        pair,
        pipSize: (instrument.pipSize ?? defaultPipSize(pair)) as DecimalString,
        hasBars: bars.length > 0,
        history: pairHistory(state, now),
        quote: forexPairQuote(bars),
        reading,
        spreadHint,
      };
    }),
  );
  return { settings, pairs };
}

export interface ForexIdeasAndRecord {
  openIdeas: ForexOpenIdeaEntry[];
  record: ForexIdeaRecordRow[];
}

// docs/adr/0090 sections 9 and 12: the page's own read, beside the click orchestrator's action —
// the user's currently open ideas and "Como as ideias envelheceram", the record of every scored
// one. `forex_read` is written once per request (ADR-0027's read-model pattern, like
// `decisions_read`): Fetha's recommendations and their outcomes are decision data. This read
// knows nothing of any click, so every idea's `continuingAt` starts `null` here; a click's own
// result fills it in for the one(s) it matched (`forexIdeaSections`, docs/adr/0090 section 8).
export async function getMyForexIdeasAndRecord(): Promise<ForexIdeasAndRecord> {
  await recordAccess("forex_read");
  const repository = await forCurrentUser(getDb(), ForexIdeasRepository);
  const [open, record] = await Promise.all([repository.openIdeas(), repository.record()]);
  const now = await forexNow();
  const openIdeas: ForexOpenIdeaEntry[] = [];
  for (const idea of open) {
    const model = cardModelFor(storedIdeaToFound(idea), brlFromSnapshot(idea));
    if (model === null) continue;
    openIdeas.push({
      ideaId: idea.id,
      strategyId: idea.strategyId,
      pair: idea.pair,
      barsOpen: barsOpenSince(idea.signalAt, idea.timeframe, now),
      model,
      continuingAt: null,
    });
  }
  return { openIdeas, record };
}

// The strategy page's own read (`/forex/estrategias/[id]`): "Como as ideias envelheceram" has no
// use there for the user's open ideas elsewhere on the desk, so this skips `openIdeas()`
// entirely rather than reading it only to discard it. Still writes `forex_read` once, the same
// read-model pattern as `getMyForexIdeasAndRecord`.
export async function getMyForexRecord(): Promise<ForexIdeaRecordRow[]> {
  await recordAccess("forex_read");
  const repository = await forCurrentUser(getDb(), ForexIdeasRepository);
  return repository.record();
}

// `decisions`' per-verdict record (docs/adr/0090 section 14): the same aggregates as
// `getMyForexRecord`, grouped by a caller-given key per idea instead of by strategy id
// (`ForexIdeasRepository.recordByGroup`), so `decisions` never reaches into this module's schema
// itself to build its own version of this join. Takes the user explicitly, like
// `loadForexResearchFacts`: `ForexResearchRepository.record()` calls this with its own
// `currentUser`, not necessarily the request's session user.
export async function getForexIdeaRecordByGroup(
  user: ScopedUser,
  groups: ReadonlyMap<string, string>,
): Promise<ForexGroupRecordRow[]> {
  await recordAccess("forex_read");
  const repository = new ForexIdeasRepository(getDb(), user);
  return repository.recordByGroup(groups);
}

export type ForexSummaryStatus =
  | { kind: "current"; summary: StoredForexBacktestSummary }
  | { kind: "stale"; summary: StoredForexBacktestSummary }
  | { kind: "missing" }
  | { kind: "history_incomplete" }
  | { kind: "spread_missing" }
  | { kind: "not_ready" };

export type ForexSummaryEntry = {
  strategyId: string;
  pair: ForexPair;
  status: ForexSummaryStatus;
};

function summaryKey(strategyId: string, pair: ForexPair): string {
  return `${strategyId}\u0000${pair}`;
}

// docs/adr/0090 section 10 and part 2 slice 7: the client orchestrator's and the card's own read
// of what a summary route call would do for a strategy × pair, built the same way
// `computeForexSummary` checks readiness (`not_ready`, `spread_missing`, `history_incomplete`),
// but with no engine run and no write: the card shows the stored summary immediately (current or
// stale, "recalculando"), and the client decides what the summaries step still owes a current
// summary to (docs/adr/0090 section 5, step 3) without ever running the engine itself.
export async function getMyForexSummaries(
  pairs: readonly ForexPair[],
  strategyIds: readonly string[],
): Promise<ForexSummaryEntry[]> {
  const repository = await forCurrentUser(getDb(), ForexRepository);
  const settings = await repository.settings(readBetterAuthSecret());
  const source = activeSource(settings);
  const entries: ForexSummaryEntry[] = [];
  const notReady = (): ForexSummaryEntry[] =>
    strategyIds.flatMap((strategyId) =>
      pairs.map((pair) => ({ strategyId, pair, status: { kind: "not_ready" as const } })),
    );
  if (source === null) return notReady();

  const study = await repository.studySettings();
  if (study.capitalMinor === null) return notReady();

  const [specs, states, summariesRepository] = await Promise.all([
    repository.specs(),
    repository.pairStates(source, pairs),
    forCurrentUser(getDb(), ForexBacktestSummariesRepository),
  ]);
  const stored = new Map(
    (await summariesRepository.readAll()).map((row) => [summaryKey(row.strategyId, row.pair), row]),
  );
  const now = await forexNow();
  const account = { currency: study.accountCurrency };

  for (const strategyId of strategyIds) {
    const strategyEntry = forexStrategyById(strategyId);
    if (strategyEntry === null) continue;
    const fraction = study.riskFraction ?? strategyEntry.definition.sizing.fraction;
    const slippagePips = study.slippagePips ?? DEFAULT_SLIPPAGE_PIPS;

    for (const [index, pair] of pairs.entries()) {
      const spec = specs.find((candidate) => candidate.pair === pair) ?? null;
      const instrument = forexInstrumentFor(pair, study, spec);
      if (instrument.spreadPips === undefined) {
        entries.push({ strategyId, pair, status: { kind: "spread_missing" } });
        continue;
      }
      const state = states[index] ?? { pair, latestBar: null, oldestBar: null, exhausted: false };
      if (!pairHistory(state, now).complete) {
        entries.push({ strategyId, pair, status: { kind: "history_incomplete" } });
        continue;
      }
      const plan = planForexSummary({
        cachedFirst: state.oldestBar,
        cachedLast: state.latestBar,
        timeframe: strategyEntry.definition.timeframe,
        now,
        definition: strategyEntry.definition,
        fraction,
        settings: { source, account, capitalMinor: study.capitalMinor, slippagePips, instrument },
      });
      if (plan === null) {
        entries.push({ strategyId, pair, status: { kind: "history_incomplete" } });
        continue;
      }
      const row = stored.get(summaryKey(strategyId, pair));
      if (row === undefined) {
        entries.push({ strategyId, pair, status: { kind: "missing" } });
        continue;
      }
      const current = isCurrentForexSummary(
        {
          definitionDigest: row.definitionDigest,
          settingsDigest: row.settingsDigest,
          period: row.summary.period,
        },
        plan,
      );
      entries.push({
        strategyId,
        pair,
        status: { kind: current ? "current" : "stale", summary: row },
      });
    }
  }
  return entries;
}
