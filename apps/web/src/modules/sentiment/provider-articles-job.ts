import type { Database } from "@/db/client";

import type { NewsSentimentProvider } from "./news-sentiment-provider";
import {
  insertNewsArticles,
  recordSentimentFetch,
  sentimentFetchesOf,
} from "./repositories/news-repository";
import { reserveProviderRequest } from "./repositories/provider-request-repository";

const ITEM_BUDGET_MS = 20_000;
const REFRESH_AFTER_MS = 20 * 60 * 60 * 1000;
// Marketaux's free plan allows 25 requests a day (marketaux.com/pricing,
// down from 100 in December 2026). The provider's reset hour is not
// documented, so the budget is counted over any rolling 24 hours, which keeps
// every calendar day under the quota whatever its time zone. The 20 cover
// every request Fetha sends, probes after a limit included; the 5 left over
// are for the same key used outside Fetha (docs/adr/0065 addenda).
const REQUESTS_PER_24_HOURS = 20;
const MAX_REQUESTS_PER_RUN = 30;

export interface ProviderArticlesOutcome {
  status: "off" | "ran" | "budget_spent" | "rate_limited" | "failed";
  refreshed: number;
  articles: number;
  failed: number;
  deferred: number;
  // Why requests failed or were rate limited, counted: the lasting record, as the request
  // ledger is deleted after 24 hours and a rate limited ticker stores no fetch.
  reasons: Record<string, number>;
}

export interface ProviderArticlesOptions {
  provider: NewsSentimentProvider | null;
  tickers: readonly string[];
  watchedTickers: readonly string[];
  now: Date;
  deadlineAt: number;
}

export async function refreshProviderArticles(
  db: Database,
  options: ProviderArticlesOptions,
): Promise<ProviderArticlesOutcome> {
  const { provider } = options;
  const outcome: ProviderArticlesOutcome = {
    status: provider ? "ran" : "off",
    refreshed: 0,
    articles: 0,
    failed: 0,
    deferred: 0,
    reasons: {},
  };
  if (!provider) {
    return outcome;
  }
  const source = provider.name;
  const reasons = new Map<string, number>();
  const fetches = await sentimentFetchesOf(db, source, options.tickers);
  const lastFetch = new Map(fetches.map((row) => [row.subject, row.fetchedAt.getTime()]));
  const watched = new Set(options.watchedTickers);
  const due = options.tickers
    .filter((ticker) => {
      const at = lastFetch.get(ticker);
      return at === undefined || options.now.getTime() - at >= REFRESH_AFTER_MS;
    })
    .sort(
      (a, b) =>
        Number(watched.has(b)) - Number(watched.has(a)) ||
        (lastFetch.get(a) ?? 0) - (lastFetch.get(b) ?? 0),
    );

  for (const [index, ticker] of due.entries()) {
    if (index >= MAX_REQUESTS_PER_RUN || Date.now() + ITEM_BUDGET_MS > options.deadlineAt) {
      outcome.deferred = due.length - index;
      break;
    }
    if (!(await reserveProviderRequest(db, source, REQUESTS_PER_24_HOURS))) {
      outcome.status = "budget_spent";
      outcome.deferred = due.length - index;
      break;
    }
    const result = await provider.latestArticles([ticker], options.now);
    if (result.kind !== "ok") {
      reasons.set(result.reason, (reasons.get(result.reason) ?? 0) + 1);
    }
    if (result.kind === "rate_limited") {
      outcome.status = "rate_limited";
      outcome.deferred = due.length - index;
      break;
    }
    if (result.kind === "failed") {
      await recordSentimentFetch(db, source, ticker, "failed", result.reason);
      outcome.failed += 1;
      continue;
    }
    outcome.articles += await insertNewsArticles(
      db,
      result.articles.map((article) => ({ ...article, provider: provider.name })),
    );
    await recordSentimentFetch(db, source, ticker, "ok");
    outcome.refreshed += 1;
  }
  return { ...outcome, reasons: Object.fromEntries(reasons) };
}
