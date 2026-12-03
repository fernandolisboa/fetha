import { and, count, eq, lt, sql } from "drizzle-orm";

import type { Database } from "@/db/client";
import { newsProviderRequests, type NewsProvider } from "../schema";

// Takes one request from the provider's rolling 24-hour budget, or answers
// false when the last 24 hours already spent it. The advisory lock makes a
// cron run and a manual run that overlap count one after the other, so the
// two can never both take the last request.
export async function reserveProviderRequest(
  db: Database,
  provider: NewsProvider,
  budget: number,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`news_provider_requests:${provider}`}))`,
    );
    const windowStart = sql`now() - interval '24 hours'`;
    await tx
      .delete(newsProviderRequests)
      .where(
        and(
          eq(newsProviderRequests.provider, provider),
          lt(newsProviderRequests.requestedAt, windowStart),
        ),
      );
    const [spent] = await tx
      .select({ requests: count() })
      .from(newsProviderRequests)
      .where(eq(newsProviderRequests.provider, provider));
    if ((spent?.requests ?? 0) >= budget) {
      return false;
    }
    await tx.insert(newsProviderRequests).values({ provider });
    return true;
  });
}
