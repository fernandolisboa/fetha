import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";

import { createOandaProvider } from "./adapters/oanda/provider";
import { createTwelveDataProvider } from "./adapters/twelve-data/provider";
import type { ForexDataProvider, ProviderFailure } from "./forex-data-provider";
import { ForexRepository } from "./forex-repository";
import type { ForexPair, ForexSource } from "./forex-types";
import { planRefresh, type PairState, type RefreshPlan } from "./refresh-plan";

const DAY_MS = 24 * 60 * 60 * 1000;
// Hourly bars older than this leave the cache; a first fetch brings about ten months.
const RETENTION_DAYS = 730;
const SPECS_MAX_AGE_MS = DAY_MS;

export type PairOutcome =
  | { pair: ForexPair; outcome: "updated"; newBars: number }
  | { pair: ForexPair; outcome: "fresh" }
  | { pair: ForexPair; outcome: "deferred" }
  | { pair: ForexPair; outcome: "failed"; reason: ProviderFailure };

export type RefreshResult =
  | { status: "disabled" }
  | { status: "key_unreadable"; source: ForexSource }
  | {
      status: "ok";
      source: ForexSource;
      pairs: PairOutcome[];
      specs: "updated" | "fresh" | "failed" | "not_offered";
    };

export interface RefreshDeps {
  fetchImpl?: typeof fetch;
  now?: Date;
  secret: string;
}

// The source whose data the app reads: OANDA when its token is saved (it quotes both sides and
// may be charted), Twelve Data otherwise; null with neither, and then nothing is fetched at all.
export function activeSource(state: {
  twelveData: { configured: boolean };
  oanda: { configured: boolean };
}): ForexSource | null {
  if (state.oanda.configured) return "oanda";
  if (state.twelveData.configured) return "twelve_data";
  return null;
}

async function planFor(
  repository: ForexRepository,
  provider: ForexDataProvider,
  states: readonly PairState[],
  now: Date,
): Promise<RefreshPlan> {
  const limits = provider.limits;
  if (limits === null) return planRefresh(states, now, { lastMinute: 0, today: 0 }, null);
  return repository.reserveCredits(provider.source, now, (usage) =>
    planRefresh(states, now, usage, limits),
  );
}

async function refreshSpecs(
  repository: ForexRepository,
  provider: ForexDataProvider,
  pairs: readonly ForexPair[],
  now: Date,
): Promise<"updated" | "fresh" | "failed" | "not_offered"> {
  if (provider.instrumentSpecs === null) return "not_offered";
  const fetchedAt = await repository.specsFetchedAt();
  if (fetchedAt !== null && now.getTime() - fetchedAt.getTime() < SPECS_MAX_AGE_MS) {
    return "fresh";
  }
  const result = await provider.instrumentSpecs(pairs);
  if (result.kind !== "ok") return "failed";
  await repository.replaceSpecs(result.value, now);
  return "updated";
}

// On demand only (no cron, docs/adr/0084): brings the user's pairs up to the newest closed hourly
// bar with the user's own key, within the provider's quota, into the user's own cache.
export async function refreshForexData(
  db: Database,
  user: ScopedUser,
  { fetchImpl = fetch, now = new Date(), secret }: RefreshDeps,
): Promise<RefreshResult> {
  const repository = new ForexRepository(db, user);
  const settings = await repository.settings(secret);
  const source = activeSource(settings);
  if (source === null) return { status: "disabled" };

  const key = await repository.readKey(source, secret);
  if (key.status !== "ok") return { status: "key_unreadable", source };
  const provider =
    source === "oanda"
      ? createOandaProvider(key.key, settings.oandaEnvironment, fetchImpl)
      : createTwelveDataProvider(key.key, fetchImpl);

  const states = await repository.pairStates(source, settings.pairs);
  const plan = await planFor(repository, provider, states, now);
  const latest = new Map(states.map((state) => [state.pair, state.latestBar]));
  const fetched = await Promise.all(
    plan.fetch.map(async ({ pair, bars }): Promise<PairOutcome> => {
      const result = await provider.hourlyBars(pair, bars, now);
      switch (result.kind) {
        case "rate_limited":
          return { pair, outcome: "deferred" };
        case "failed":
          return { pair, outcome: "failed", reason: result.reason };
        case "ok": {
          await repository.upsertHourlyBars(source, pair, result.value);
          const before = latest.get(pair)?.getTime() ?? -Infinity;
          const newBars = result.value.filter((bar) => new Date(bar.time).getTime() > before);
          return { pair, outcome: "updated", newBars: newBars.length };
        }
      }
    }),
  );

  const specs = await refreshSpecs(repository, provider, settings.pairs, now);
  await repository.prune(now, new Date(now.getTime() - RETENTION_DAYS * DAY_MS));

  const byPair = new Map<ForexPair, PairOutcome>([
    ...plan.fresh.map((pair): [ForexPair, PairOutcome] => [pair, { pair, outcome: "fresh" }]),
    ...plan.deferred.map((pair): [ForexPair, PairOutcome] => [pair, { pair, outcome: "deferred" }]),
    ...fetched.map((outcome): [ForexPair, PairOutcome] => [outcome.pair, outcome]),
  ]);
  return {
    status: "ok",
    source,
    pairs: settings.pairs.flatMap((pair) => {
      const outcome = byPair.get(pair);
      return outcome === undefined ? [] : [outcome];
    }),
    specs,
  };
}
