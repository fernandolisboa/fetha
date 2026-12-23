import { Decimal } from "decimal.js";

import { matchModelId } from "./model-id";

export interface BilledTokens {
  uncachedInputTokens: number;
  cachedInputTokens: number;
  // All cache writes; `cacheWrite1hTokens` is the part of them written for one hour.
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
  outputTokens: number;
}

// US$ per million tokens.
interface Price {
  input: string;
  output: string;
  cacheRead: string;
  cacheWrite5m: string;
  cacheWrite1h: string;
}

const OPUS: Price = {
  input: "4",
  output: "20",
  cacheRead: "0.20",
  cacheWrite5m: "5",
  cacheWrite1h: "8",
};
const SONNET: Price = {
  input: "2",
  output: "10",
  cacheRead: "0.10",
  cacheWrite5m: "2.50",
  cacheWrite1h: "4",
};
const HAIKU_SHORT: Price = {
  input: "0.10",
  output: "0.50",
  cacheRead: "0.01",
  cacheWrite5m: "0.125",
  cacheWrite1h: "0.20",
};
const HAIKU_LONG: Price = {
  input: "0.50",
  output: "2.50",
  cacheRead: "0.05",
  cacheWrite5m: "0.625",
  cacheWrite1h: "1",
};
const HAIKU_LONG_PROMPT_ABOVE = 100_000;

// Published list prices checked on 2026-12-10. A version that is not here has no known price.
function priceOf(model: string, promptTokens: number): Price | null {
  const match = matchModelId(model);
  if (!match) return null;
  const version = `${match.family}-${String(match.major)}.${String(match.minor)}`;
  switch (version) {
    case "opus-5.5":
    case "opus-5.6":
      return OPUS;
    case "sonnet-5.5":
    case "sonnet-5.6":
      return SONNET;
    case "haiku-5.5":
      return promptTokens > HAIKU_LONG_PROMPT_ABOVE ? HAIKU_LONG : HAIKU_SHORT;
    default:
      return null;
  }
}

export function estimateCostUsd(model: string, usage: BilledTokens): string | null {
  const price = priceOf(
    model,
    usage.uncachedInputTokens + usage.cachedInputTokens + usage.cacheWriteTokens,
  );
  if (!price) return null;
  return new Decimal(price.input)
    .times(usage.uncachedInputTokens)
    .plus(new Decimal(price.output).times(usage.outputTokens))
    .plus(new Decimal(price.cacheRead).times(usage.cachedInputTokens))
    .plus(new Decimal(price.cacheWrite5m).times(usage.cacheWriteTokens - usage.cacheWrite1hTokens))
    .plus(new Decimal(price.cacheWrite1h).times(usage.cacheWrite1hTokens))
    .dividedBy(1_000_000)
    .toFixed();
}

// The provider's web search fee, US$ 10 per 1,000 searches beside the tokens, from its web search
// tool documentation read on 2026-12-22.
const WEB_SEARCH_FEE_USD = "0.01";

export function webSearchFeeUsd(searches: number): string {
  return new Decimal(WEB_SEARCH_FEE_USD).times(searches).toFixed();
}
