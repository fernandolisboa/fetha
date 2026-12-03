import { cache } from "react";
import type { DecimalString } from "@fetha/contracts";
import type { MarketView } from "@fetha/engine";

import { getDb } from "@/db/client";
import { readBetterAuthSecret } from "@/lib/secret-box";
import { forCurrentUser } from "@/modules/auth";

import { barsOf } from "./forex-bars";
import { forexInstrumentFor } from "./forex-instrument";
import { forexNow } from "./forex-now";
import { buildForexView, conversionCandidates } from "./forex-view";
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

// A view of the user's own cache for one pair (docs/adr/0090 section 11): the pair at `timeframe`
// and whichever of its conversion candidates are in the user's list, cut at `until`.
export async function forexViewFor(
  pair: ForexPair,
  timeframe: ForexTimeframe,
  until: Date,
): Promise<MarketView | null> {
  const settings = await getMyForexSettings();
  const source = settings.source;
  if (source === null) return null;
  const repository = await forCurrentUser(getDb(), ForexRepository);
  const wanted = [pair, ...conversionCandidates(pair, settings.study.accountCurrency)].filter(
    (candidate) => settings.pairs.includes(candidate),
  );
  const hourly = new Map(
    await Promise.all(
      wanted.map(
        async (candidate) => [candidate, await repository.hourlyBars(source, candidate)] as const,
      ),
    ),
  );
  return buildForexView({
    pair,
    timeframe,
    until,
    source,
    accountCurrency: settings.study.accountCurrency,
    hourly,
  });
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
  const pairs = await Promise.all(
    settings.pairs.map(async (pair, index): Promise<ForexDeskPair> => {
      const bars = hourly.get(pair) ?? [];
      const spec = specs.find((candidate) => candidate.pair === pair) ?? null;
      const instrument = forexInstrumentFor(pair, settings.study, spec);
      const state = states[index] ?? { pair, latestBar: null, oldestBar: null, exhausted: false };
      const view = buildForexView({
        pair,
        timeframe: "D1",
        until: now,
        source,
        accountCurrency: settings.study.accountCurrency,
        hourly,
      });
      const [reading, spreadHint] = await Promise.all([
        bars.length === 0 ? null : readForexPair(view, instrument, now),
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
