import { formatDate } from "@/lib/format/date-time";

import type { SentimentView } from "./queries";
import { t } from "./strings";

export type EarlierNews =
  | { kind: "with_articles"; at: Date }
  | { kind: "without_articles"; at: Date }
  // Articles stored before successes were dated.
  | { kind: "undated" }
  | { kind: "none" };

export type ProviderNewsState =
  | { kind: "never_asked" }
  | { kind: "no_article"; at: Date }
  | { kind: "collected"; at: Date | null }
  | { kind: "failed"; at: Date; earlier: EarlierNews };

export function providerNewsState({
  articles,
  lastAttempt,
  lastSuccessAt,
}: Pick<
  SentimentView["provider"],
  "articles" | "lastAttempt" | "lastSuccessAt"
>): ProviderNewsState {
  const hasArticles = articles.length > 0;
  if (lastAttempt === null) {
    return hasArticles ? { kind: "collected", at: null } : { kind: "never_asked" };
  }
  if (lastAttempt.status === "ok") {
    return hasArticles
      ? { kind: "collected", at: lastAttempt.at }
      : { kind: "no_article", at: lastAttempt.at };
  }
  let earlier: EarlierNews;
  if (lastSuccessAt !== null) {
    earlier = { kind: hasArticles ? "with_articles" : "without_articles", at: lastSuccessAt };
  } else {
    earlier = { kind: hasArticles ? "undated" : "none" };
  }
  return { kind: "failed", at: lastAttempt.at, earlier };
}

function earlierSentence(earlier: EarlierNews): string {
  const labels = t.provider.earlier;
  switch (earlier.kind) {
    case "with_articles":
      return labels.withArticles(formatDate(earlier.at));
    case "without_articles":
      return labels.withoutArticles(formatDate(earlier.at));
    case "undated":
      return labels.undated;
    case "none":
      return labels.none;
  }
}

export function providerNewsSentence(state: ProviderNewsState): string | null {
  const labels = t.provider;
  switch (state.kind) {
    case "never_asked":
      return labels.neverAsked;
    case "no_article":
      return labels.noArticle(formatDate(state.at));
    case "collected":
      return state.at === null ? null : labels.collected(formatDate(state.at));
    case "failed":
      return `${labels.failed(formatDate(state.at))} ${earlierSentence(state.earlier)}`;
  }
}
