import type { ProviderFailure } from "./forex-data-provider";
import { forexPairLabel, type ForexPair } from "./forex-types";
import type { DeferredReason } from "./refresh";
import type { ForexSetupIncomplete } from "./screen-state";
import { t } from "./strings";

const REASONS: readonly DeferredReason[] = [
  "quota_minute",
  "quota_day",
  "provider_rate_limited",
  "history_restarted",
];

function joinPairs(pairs: readonly ForexPair[]): string {
  const labels = pairs.map(forexPairLabel);
  if (labels.length <= 1) return labels.join("");
  return `${labels.slice(0, -1).join(", ")} ${t.screen.and} ${labels.at(-1) ?? ""}`;
}

// What a refresh left for later and why, one line per reason, from the report's own reasons
// (docs/adr/0090 section 4).
export function stoppedEarlyLines(
  deferred: readonly { pair: ForexPair; reason: DeferredReason }[],
  retryAfterSeconds: number | null,
): string[] {
  return REASONS.flatMap((reason) => {
    const pairs = deferred.filter((entry) => entry.reason === reason).map((entry) => entry.pair);
    if (pairs.length === 0) return [];
    const list = joinPairs(pairs);
    switch (reason) {
      case "quota_minute":
        return [
          t.screen.stopped.quota_minute(
            list,
            pairs.length,
            retryAfterSeconds === null ? null : Math.ceil(retryAfterSeconds / 60),
          ),
        ];
      case "quota_day":
        return [t.screen.stopped.quota_day(list, pairs.length)];
      case "provider_rate_limited":
        return [t.screen.stopped.provider_rate_limited(list, pairs.length)];
      case "history_restarted":
        return [t.screen.stopped.history_restarted(list, pairs.length)];
    }
  });
}

// What the study account lacks for a run (docs/adr/0090 section 2, "setup incomplete"), shared by
// the notice and the "Buscar recomendações" button's own disabled reason.
export function setupIncompleteLine(state: ForexSetupIncomplete): string {
  const parts = [
    state.capitalMissing ? t.screen.missingCapital : null,
    state.pairsWithoutSpread.length > 0
      ? t.screen.missingSpread(state.pairsWithoutSpread.map(forexPairLabel).join(", "))
      : null,
  ];
  return parts.filter((part) => part !== null).join("; ");
}

export function failedPairLines(
  failed: readonly { pair: ForexPair; reason: ProviderFailure }[],
): string[] {
  return failed.map(({ pair, reason }) =>
    t.screen.failedPair(forexPairLabel(pair), t.data.reasons[reason]),
  );
}
