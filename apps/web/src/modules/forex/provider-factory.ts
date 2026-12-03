import { readE2EForexReplay } from "@/modules/auth";

import { createOandaProvider } from "./adapters/oanda/provider";
import { createTwelveDataProvider } from "./adapters/twelve-data/provider";
import { createReplayForexProvider } from "./e2e-forex-replay";
import type { ForexDataProvider } from "./forex-data-provider";
import type { ForexSource, OandaEnvironment } from "./forex-types";

export interface ForexProviderOptions {
  source: ForexSource;
  key: string;
  environment: OandaEnvironment;
  fetchImpl?: typeof fetch;
  replay?: boolean;
}

export function createForexProvider({
  source,
  key,
  environment,
  fetchImpl = fetch,
  replay = readE2EForexReplay(),
}: ForexProviderOptions): ForexDataProvider {
  if (replay) return createReplayForexProvider(source, key);
  return source === "oanda"
    ? createOandaProvider(key, environment, fetchImpl)
    : createTwelveDataProvider(key, fetchImpl);
}
