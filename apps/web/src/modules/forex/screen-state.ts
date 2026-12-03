import type { RefreshForexActionResult } from "./actions";
import type { ProviderFailure } from "./forex-data-provider";
import type { ForexPair, ForexSource } from "./forex-types";
import type { DeferredReason } from "./refresh";
import type { PairHistory } from "./refresh-plan";
import type { ForexStudySettings } from "./study-settings";

export type ForexRefreshState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; result: RefreshForexActionResult }
  | { kind: "failed" };

export interface ForexScreenPair {
  pair: ForexPair;
  hasBars: boolean;
  history: PairHistory;
}

export interface ForexScreenInput {
  source: ForexSource | null;
  keyReadable: boolean;
  study: ForexStudySettings;
  pairs: readonly ForexScreenPair[];
  refresh: ForexRefreshState;
}

export type ForexScreenState =
  | { kind: "no_key" }
  | { kind: "key_unreadable" }
  | { kind: "setup_incomplete"; capitalMissing: boolean; pairsWithoutSpread: ForexPair[] }
  | { kind: "first_fetch" }
  | { kind: "first_backfill"; pairs: { pair: ForexPair; months: number }[] }
  | { kind: "running" }
  | {
      kind: "stopped_early";
      deferred: { pair: ForexPair; reason: DeferredReason }[];
      retryAfterSeconds: number | null;
    }
  | {
      kind: "error";
      pairs: { pair: ForexPair; reason: ProviderFailure }[];
      refresh: "rate_limited" | "unavailable" | null;
    };

function refreshStates(refresh: ForexRefreshState): ForexScreenState[] {
  switch (refresh.kind) {
    case "idle":
      return [];
    case "running":
      return [{ kind: "running" }];
    case "failed":
      return [{ kind: "error", pairs: [], refresh: "unavailable" }];
    case "done":
      break;
  }
  const { result } = refresh;
  switch (result.status) {
    case "disabled":
    case "key_unreadable":
      return [];
    case "error":
      return [{ kind: "error", pairs: [], refresh: result.error }];
    case "ok": {
      const states: ForexScreenState[] = [];
      const deferred = result.pairs.flatMap((row) =>
        row.deferred === null ? [] : [{ pair: row.pair, reason: row.deferred }],
      );
      if (deferred.length > 0) {
        states.push({
          kind: "stopped_early",
          deferred,
          retryAfterSeconds: result.retryAfterSeconds,
        });
      }
      const failed = result.pairs.flatMap((row) =>
        row.outcome === "failed" ? [{ pair: row.pair, reason: row.reason }] : [],
      );
      if (failed.length > 0) states.push({ kind: "error", pairs: failed, refresh: null });
      return states;
    }
  }
}

// Several states hold at once (docs/adr/0090 section 2), except the two that leave nothing else
// to show: without a key, or with one that no longer opens, the desk is only the way to save it.
export function forexScreenState(input: ForexScreenInput): ForexScreenState[] {
  const { refresh } = input;
  const refreshed = refresh.kind === "done" ? refresh.result.status : null;
  if (input.source === null || refreshed === "disabled") return [{ kind: "no_key" }];
  if (!input.keyReadable || refreshed === "key_unreadable") return [{ kind: "key_unreadable" }];

  const states: ForexScreenState[] = [];
  const { study } = input;
  const capitalMissing = study.capitalMinor === null;
  const pairsWithoutSpread = input.pairs
    .filter(({ pair }) => (study.pairOverrides[pair]?.spreadPips ?? study.spreadPips) === null)
    .map(({ pair }) => pair);
  if (capitalMissing || pairsWithoutSpread.length > 0) {
    states.push({ kind: "setup_incomplete", capitalMissing, pairsWithoutSpread });
  }

  if (!input.pairs.some((row) => row.hasBars)) {
    states.push({ kind: "first_fetch" });
  } else {
    const short = input.pairs
      .filter((row) => row.hasBars && !row.history.complete)
      .map((row) => ({ pair: row.pair, months: row.history.months }));
    if (short.length > 0) states.push({ kind: "first_backfill", pairs: short });
  }

  return [...states, ...refreshStates(refresh)];
}
