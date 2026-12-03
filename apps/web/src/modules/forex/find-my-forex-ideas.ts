import { forexDefaults } from "@fetha/engine";
import type { MarketView } from "@fetha/engine";
import type {
  DecimalString,
  ForexAccountCurrency,
  ForexInstrument,
  MinorUnits,
} from "@fetha/contracts";

import { getDb } from "@/db/client";
import { readBetterAuthSecret } from "@/lib/secret-box";
import type { CurrentUser } from "@/modules/auth";

import { priceForexBrlRisk, type ForexBrlRisk } from "./brl-equivalent";
import {
  findForexIdea,
  type ForexIdeaFound,
  type ForexIdeaJob,
  type ForexIdeaOutcome,
} from "./find-forex-ideas";
import { forexInstrumentFor } from "./forex-instrument";
import { loadForexView } from "./forex-view-loader";
import { activeSource, ForexRepository } from "./forex-repository";
import type { ForexSource } from "./forex-types";
import { forexStrategyById, forexStrategyCatalog } from "./strategy-catalog";

// Everything `toNewForexIdea` (store-forex-idea.ts) needs beside the engine's own outcome: the
// context one idea was found in, for the caller that stores it (slice 3).
export type ForexIdeaFoundContext = {
  source: ForexSource;
  accountCurrency: ForexAccountCurrency;
  capitalMinor: MinorUnits;
  riskFraction: DecimalString;
  slippagePips: DecimalString;
  instrument: ForexInstrument;
};

export type ForexIdeaWithBrl = ForexIdeaFound & {
  brl: ForexBrlRisk;
  context: ForexIdeaFoundContext;
};
export type MyForexIdeaResult =
  ForexIdeaWithBrl | (ForexIdeaOutcome & { kind: Exclude<ForexIdeaOutcome["kind"], "idea"> });

const DEFAULT_SLIPPAGE_PIPS = forexDefaults.slippagePips as DecimalString;

// docs/adr/0090 sections 5 and 6, this slice's seam: settings, the view loader, PTAX and
// `findForexIdeas` tied together. Returns the candidates only — nothing is stored yet (slice 3
// adds `forex_ideas`, the open-idea rule and persistence; this function is where that call goes).
export async function findMyForexIdeas(user: CurrentUser, now: Date): Promise<MyForexIdeaResult[]> {
  const db = getDb();
  const repository = new ForexRepository(db, user);
  const settings = await repository.settings(readBetterAuthSecret());
  const source = activeSource(settings);
  if (source === null) return [];

  const study = await repository.studySettings();
  if (study.capitalMinor === null) return [];

  const specs = await repository.specs();
  const enabledIds = study.enabledStrategies ?? forexStrategyCatalog.map((entry) => entry.id);
  const capitalMinor: MinorUnits = study.capitalMinor;
  const account = { currency: study.accountCurrency };
  const slippagePips = study.slippagePips ?? DEFAULT_SLIPPAGE_PIPS;
  const nowInstant = now.toISOString();

  const jobs: ForexIdeaJob[] = [];
  const viewByKey = new Map<string, Promise<MarketView>>();
  for (const pair of settings.pairs) {
    const spec = specs.find((candidate) => candidate.pair === pair) ?? null;
    const instrument = forexInstrumentFor(pair, study, spec);
    const hasSpread = instrument.spreadPips !== undefined;
    for (const id of enabledIds) {
      const entry = forexStrategyById(id);
      if (entry === null) continue;
      const viewKey = `${pair}|${entry.definition.timeframe}|${study.accountCurrency}`;
      let viewPromise = viewByKey.get(viewKey);
      if (viewPromise === undefined) {
        viewPromise = loadForexView({
          repository,
          source,
          pair,
          timeframe: entry.definition.timeframe,
          accountCurrency: study.accountCurrency,
          userPairs: settings.pairs,
          until: now,
        });
        viewByKey.set(viewKey, viewPromise);
      }
      const view = await viewPromise;
      jobs.push({
        pair,
        strategyId: id,
        definition: entry.definition,
        timeframe: entry.definition.timeframe,
        view,
        instrument,
        hasSpread,
        account,
        capitalMinor,
        riskFraction: study.riskFraction ?? entry.definition.sizing.fraction,
        slippagePips,
      });
    }
  }

  return Promise.all(
    jobs.map(async (job): Promise<MyForexIdeaResult> => {
      const outcome = await findForexIdea(job, nowInstant);
      if (outcome.kind !== "idea") return outcome;
      const brl = await priceForexBrlRisk({
        db,
        view: job.view,
        pair: outcome.pair,
        at: outcome.signal.at,
        side: outcome.signal.side,
        units: outcome.pricing.units,
        entry: outcome.pricing.entry,
        stop: outcome.pricing.stop ?? outcome.pricing.entry,
        ...(outcome.pricing.target === null ? {} : { target: outcome.pricing.target }),
        instrument: job.instrument,
        accountCurrency: study.accountCurrency,
      });
      return {
        ...outcome,
        brl,
        context: {
          source,
          accountCurrency: study.accountCurrency,
          capitalMinor: job.capitalMinor,
          riskFraction: job.riskFraction,
          slippagePips: job.slippagePips,
          instrument: job.instrument,
        },
      };
    }),
  );
}
