import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";

import { fetchRealDollarIndex } from "./adapters/bacen-sgs/fetch";
import { fetchUsOvernightRate } from "./adapters/new-york-fed/fetch";
import { upsertExchangeRateContext } from "./repositories/exchange-rate-context-repository";

// The two reads are independent: one failing still stores the other, and the throw afterwards
// records the run `failed`, so a later run of the same day retries both.
export async function ingestExchangeRateContext(
  db: Database,
  today: string,
  fetchImpl: typeof fetch,
): Promise<number> {
  const reads = [
    async () => {
      const points = await fetchRealDollarIndex(today, fetchImpl);
      return upsertExchangeRateContext(
        db,
        points.map(({ month, value }) => ({ series: "usd_real_index", date: month, value })),
      );
    },
    async () => {
      const { date, annualRate } = await fetchUsOvernightRate(fetchImpl);
      return upsertExchangeRateContext(db, [
        { series: "us_overnight_rate", date, value: annualRate },
      ]);
    },
  ];
  let rowCount = 0;
  const failures: string[] = [];
  for (const read of reads) {
    try {
      rowCount += await read();
    } catch (error) {
      failures.push(safeDbErrorMessage(error));
    }
  }
  if (failures.length > 0) {
    throw new Error(failures.join("; "));
  }
  return rowCount;
}
