import type { ForexAccountCurrency } from "@fetha/contracts";
import type { MarketView } from "@fetha/engine";

import { conversionCandidates, buildForexView } from "./forex-view";
import type { ForexRepository } from "./forex-repository";
import type { ForexHourlyBar, ForexPair, ForexSource, ForexTimeframe } from "./forex-types";

export type LoadForexViewInput = {
  repository: ForexRepository;
  source: ForexSource;
  pair: ForexPair;
  timeframe: ForexTimeframe;
  accountCurrency: ForexAccountCurrency;
  userPairs: readonly ForexPair[];
  until: Date;
};

// docs/adr/0090 section 11, last paragraph: the view a run needs, read from the user's own cache
// through `ForexRepository` (tenant isolation, ADR-0084) — the pair's candles at the strategy's
// timeframe plus only the conversion candidates that are in the user's own pair list. A
// candidate outside the list is left out on purpose: the engine then answers `insufficient_data`
// naming it (docs/adr/0090 section 6), rather than this loader silently reading a pair the user
// never added.
export async function loadForexView(input: LoadForexViewInput): Promise<MarketView> {
  const candidates = conversionCandidates(input.pair, input.accountCurrency).filter((candidate) =>
    input.userPairs.includes(candidate),
  );
  const pairsToLoad = [input.pair, ...candidates];
  const hourly = new Map<ForexPair, readonly ForexHourlyBar[]>(
    await Promise.all(
      pairsToLoad.map(
        async (pair) => [pair, await input.repository.hourlyBars(input.source, pair)] as const,
      ),
    ),
  );
  return buildForexView({
    pair: input.pair,
    timeframe: input.timeframe,
    until: input.until,
    source: input.source,
    accountCurrency: input.accountCurrency,
    hourly,
  });
}
