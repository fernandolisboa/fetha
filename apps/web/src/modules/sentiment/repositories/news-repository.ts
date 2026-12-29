import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import type { DecimalString } from "@fetha/contracts";

import type { Database } from "@/db/client";
import {
  newsArticles,
  sentimentFetches,
  type NewsProvider,
  type SentimentFetchSource,
  type SentimentFetchStatus,
} from "../schema";

export interface SentimentFetch {
  subject: string;
  fetchedAt: Date;
}

export interface NewsArticle {
  provider: NewsProvider;
  articleId: string;
  ticker: string;
  title: string;
  url: string;
  source: string;
  publishedAt: Date;
  sentiment: DecimalString;
}

export async function sentimentFetchesOf(
  db: Database,
  source: SentimentFetchSource,
  subjects: readonly string[],
): Promise<SentimentFetch[]> {
  if (subjects.length === 0) {
    return [];
  }
  return db
    .select({
      subject: sentimentFetches.subject,
      fetchedAt: sentimentFetches.fetchedAt,
    })
    .from(sentimentFetches)
    .where(
      and(eq(sentimentFetches.source, source), inArray(sentimentFetches.subject, [...subjects])),
    );
}

export async function recordSentimentFetch(
  db: Database,
  source: SentimentFetchSource,
  subject: string,
  status: SentimentFetchStatus,
  reason: string | null = null,
): Promise<void> {
  await db
    .insert(sentimentFetches)
    .values({ source, subject, status, reason, succeededAt: status === "ok" ? sql`now()` : null })
    .onConflictDoUpdate({
      target: [sentimentFetches.source, sentimentFetches.subject],
      set: {
        status,
        reason,
        fetchedAt: sql`now()`,
        ...(status === "ok" ? { succeededAt: sql`now()` } : {}),
      },
    });
}

export interface SentimentFetchState {
  status: SentimentFetchStatus;
  fetchedAt: Date;
  succeededAt: Date | null;
}

export async function sentimentFetchState(
  db: Database,
  source: SentimentFetchSource,
  subject: string,
): Promise<SentimentFetchState | null> {
  const [row] = await db
    .select({
      status: sentimentFetches.status,
      fetchedAt: sentimentFetches.fetchedAt,
      succeededAt: sentimentFetches.succeededAt,
    })
    .from(sentimentFetches)
    .where(and(eq(sentimentFetches.source, source), eq(sentimentFetches.subject, subject)));
  return row ?? null;
}

export async function insertNewsArticles(
  db: Database,
  articles: readonly NewsArticle[],
): Promise<number> {
  if (articles.length === 0) {
    return 0;
  }
  const rows = await db
    .insert(newsArticles)
    .values([...articles])
    .onConflictDoNothing({
      target: [newsArticles.provider, newsArticles.articleId, newsArticles.ticker],
    })
    .returning({ articleId: newsArticles.articleId });
  return rows.length;
}

export async function latestNewsArticles(
  db: Database,
  ticker: string,
  limit: number,
  until?: Date,
): Promise<NewsArticle[]> {
  return db
    .select({
      provider: newsArticles.provider,
      articleId: newsArticles.articleId,
      ticker: newsArticles.ticker,
      title: newsArticles.title,
      url: newsArticles.url,
      source: newsArticles.source,
      publishedAt: newsArticles.publishedAt,
      sentiment: newsArticles.sentiment,
    })
    .from(newsArticles)
    .where(
      and(
        eq(newsArticles.ticker, ticker),
        until === undefined ? undefined : lte(newsArticles.publishedAt, until),
      ),
    )
    .orderBy(desc(newsArticles.publishedAt))
    .limit(limit);
}
