import { cache } from "react";
import type { MarketView } from "@fetha/engine";

import { getDb } from "@/db/client";
import { readBetterAuthSecret } from "@/lib/secret-box";
import { forCurrentUser } from "@/modules/auth";

import { barsOf } from "./forex-bars";
import { forexNow } from "./forex-now";
import { buildForexView, conversionCandidates } from "./forex-view";
import {
  activeSource,
  ForexRepository,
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
