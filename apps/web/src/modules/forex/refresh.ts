import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";

import type { ForexDataProvider, ProviderFailure } from "./forex-data-provider";
import { activeSource, ForexRepository } from "./forex-repository";
import type { ForexHourlyBar, ForexPair, ForexSource } from "./forex-types";
import { createForexProvider } from "./provider-factory";
import {
  backfillExhausted,
  forwardJoins,
  historyStart,
  pairHistory,
  planRefresh,
  type PairHistory,
  type PairState,
  type PlannedRequest,
  type QuotaReason,
  type RefreshPlan,
} from "./refresh-plan";

const DAY_MS = 24 * 60 * 60 * 1000;
const SPECS_MAX_AGE_MS = DAY_MS;
// The minute quota is counted over the last 60 seconds of bookings, so a minute from now every
// credit booked so far has left the window; a provider's own 429 is read as the same minute.
const MINUTE_QUOTA_RETRY_SECONDS = 60;

// `history_restarted`: a forward window could not join the cache to the present, so the pair's
// older hours were dropped and its history starts again from what the provider holds.
export type DeferredReason = QuotaReason | "provider_rate_limited" | "history_restarted";

// `deferred` names why some request of the pair was left for a later sync (its forward request or
// its backfill page); `outcome` is what happened to its data now.
export type PairOutcome = {
  pair: ForexPair;
  history: PairHistory;
  deferred: DeferredReason | null;
} & (
  | { outcome: "updated"; newBars: number }
  | { outcome: "fresh" }
  | { outcome: "deferred" }
  | { outcome: "failed"; reason: ProviderFailure }
);

export type RefreshResult =
  | { status: "disabled" }
  | { status: "key_unreadable"; source: ForexSource }
  | {
      status: "ok";
      source: ForexSource;
      pairs: PairOutcome[];
      specs: "updated" | "fresh" | "failed" | "not_offered";
      retryAfterSeconds: number | null;
    };

export interface RefreshDeps {
  fetchImpl?: typeof fetch;
  now?: Date;
  secret: string;
}

type RequestOutcome = PlannedRequest &
  (
    | { result: "stored"; newBars: number }
    | { result: "restart"; bars: ForexHourlyBar[] }
    | { result: "rate_limited" }
    | { result: "failed"; reason: ProviderFailure }
  );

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
  const [fetchedAt, stored] = await Promise.all([repository.specsFetchedAt(), repository.specs()]);
  const storedPairs = new Set(stored.map((spec) => spec.pair));
  if (
    fetchedAt !== null &&
    now.getTime() - fetchedAt.getTime() < SPECS_MAX_AGE_MS &&
    pairs.every((pair) => storedPairs.has(pair))
  ) {
    return "fresh";
  }
  const result = await provider.instrumentSpecs(pairs);
  if (result.kind !== "ok") return "failed";
  await repository.replaceSpecs(result.value, now);
  return "updated";
}

async function runRequest(
  repository: ForexRepository,
  provider: ForexDataProvider,
  planned: PlannedRequest,
  before: PairState | undefined,
  now: Date,
): Promise<RequestOutcome> {
  const result = await provider.hourlyBars(planned.pair, planned.request, now);
  switch (result.kind) {
    case "rate_limited":
      return { ...planned, result: "rate_limited" };
    case "failed":
      return { ...planned, result: "failed", reason: result.reason };
    case "ok": {
      const { request } = planned;
      if (
        planned.purpose === "forward" &&
        request.kind === "range" &&
        !forwardJoins(result.value, request)
      ) {
        return { ...planned, result: "restart", bars: result.value };
      }
      if (
        planned.purpose === "backfill" &&
        request.kind === "range" &&
        backfillExhausted(result.value, request)
      ) {
        await repository.markExhausted(provider.source, planned.pair, request.from, now);
      }
      if (result.value.length === 0) return { ...planned, result: "stored", newBars: 0 };
      await repository.upsertHourlyBars(provider.source, planned.pair, result.value);
      const latest = before?.latestBar?.getTime() ?? -Infinity;
      const oldest = before?.oldestBar?.getTime() ?? Infinity;
      const newBars = result.value.filter((bar) => {
        const time = Date.parse(bar.time);
        return time > latest || time < oldest;
      }).length;
      return { ...planned, result: "stored", newBars };
    }
  }
}

function pairOutcome(
  pair: ForexPair,
  history: PairHistory,
  plan: RefreshPlan,
  done: readonly RequestOutcome[],
): PairOutcome {
  const forward = done.find((entry) => entry.pair === pair && entry.purpose === "forward");
  const backfill = done.find((entry) => entry.pair === pair && entry.purpose === "backfill");
  const planDeferred = (purpose: PlannedRequest["purpose"]) =>
    plan.deferred.find((entry) => entry.pair === pair && entry.purpose === purpose)?.reason;
  const rateLimited = (entry: RequestOutcome | undefined) =>
    entry?.result === "rate_limited" ? ("provider_rate_limited" as const) : undefined;
  const restarted = forward?.result === "restart" ? ("history_restarted" as const) : undefined;
  const forwardDeferred = planDeferred("forward") ?? rateLimited(forward) ?? restarted;
  const deferred = forwardDeferred ?? planDeferred("backfill") ?? rateLimited(backfill) ?? null;
  const base = { pair, history, deferred };

  const failed = [forward, backfill].find((entry) => entry?.result === "failed");
  if (failed?.result === "failed") return { ...base, outcome: "failed", reason: failed.reason };
  if (forwardDeferred !== undefined) return { ...base, outcome: "deferred" };
  const stored = [forward, backfill].filter((entry) => entry?.result === "stored");
  if (stored.length === 0) return { ...base, outcome: "fresh" };
  const newBars = stored.reduce((total, entry) => total + entry.newBars, 0);
  return { ...base, outcome: "updated", newBars };
}

// On demand only (no cron, docs/adr/0084): brings the user's pairs up to the newest closed hourly
// bar and back toward the 730-day history with the user's own key, within the provider's quota,
// into the user's own cache (docs/adr/0090 section 4).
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
  const provider = createForexProvider({
    source,
    key: key.key,
    environment: settings.oandaEnvironment,
    fetchImpl,
  });

  const states = await repository.pairStates(source, settings.pairs);
  const plan = await planFor(repository, provider, states, now);
  const before = new Map(states.map((state) => [state.pair, state]));
  const done = await Promise.all(
    plan.requests.map((planned) =>
      runRequest(repository, provider, planned, before.get(planned.pair), now),
    ),
  );

  // After every request has landed, so a backfill page of the same pair cannot write behind it.
  for (const entry of done) {
    if (entry.result === "restart") {
      await repository.restartHistory(provider.source, entry.pair, entry.bars);
    }
  }

  const specs = await refreshSpecs(repository, provider, settings.pairs, now);
  await repository.prune(now, historyStart(now));

  const after = new Map(
    (await repository.pairStates(source, settings.pairs)).map((state) => [state.pair, state]),
  );
  const pairs = settings.pairs.map((pair) => {
    const state = after.get(pair) ?? { pair, latestBar: null, oldestBar: null, exhausted: false };
    return pairOutcome(pair, pairHistory(state, now), plan, done);
  });
  return {
    status: "ok",
    source,
    pairs,
    specs,
    retryAfterSeconds:
      plan.deferred.some((entry) => entry.reason === "quota_minute") ||
      done.some((entry) => entry.result === "rate_limited")
        ? MINUTE_QUOTA_RETRY_SECONDS
        : null,
  };
}
