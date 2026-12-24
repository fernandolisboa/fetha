import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";

import { ingestExchangeRateContext } from "./exchange-rate-context-source";
import { isOffCriticalPathSource, runSessionBoundSource, runSource } from "./ingest";
import {
  latestUsOvernightRate,
  realDollarIndex,
} from "./repositories/exchange-rate-context-repository";
import { exchangeRateContext, ingestionRuns } from "./schema";

const TODAY = "2026-12-23";
const MAX_DURATION_MS = 300_000;

async function cleanup(): Promise<void> {
  const db = getDb();
  await db.delete(exchangeRateContext);
  await db.delete(ingestionRuns).where(eq(ingestionRuns.source, "exchange_rate_context"));
}

beforeEach(cleanup);
afterEach(cleanup);

interface Answers {
  index?: string;
  rate?: number;
}

// A side left out answers 404, which is not retried.
function providers({ index, rate }: Answers) {
  return vi.fn<typeof fetch>((input) => {
    const url = input as string;
    if (url.includes("bcdata.sgs.11753/") && index !== undefined) {
      return Promise.resolve(new Response(JSON.stringify([{ data: "01/09/2026", valor: index }])));
    }
    if (url.includes("markets.newyorkfed.org") && rate !== undefined) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            refRates: [{ effectiveDate: "2026-12-22", type: "EFFR", percentRate: rate }],
          }),
        ),
      );
    }
    return Promise.resolve(new Response("not found", { status: 404 }));
  });
}

function run(fetchImpl: typeof fetch) {
  const db = getDb();
  return runSource(db, "exchange_rate_context", TODAY, MAX_DURATION_MS, () =>
    ingestExchangeRateContext(db, TODAY, fetchImpl),
  );
}

describe("exchange_rate_context source", () => {
  it("stores both series on the first run", async () => {
    const outcome = await run(providers({ index: "130.47", rate: 4.14 }));

    expect(outcome).toEqual({ source: "exchange_rate_context", skipped: false, rowCount: 2 });
    expect(await realDollarIndex(getDb())).toEqual([
      { month: "2026-09-01", value: "130.47000000" },
    ]);
    expect(await latestUsOvernightRate(getDb(), TODAY)).toEqual({
      date: "2026-12-22",
      annualRate: "0.04140000",
    });
  });

  it("overwrites a revised value on a later run", async () => {
    await run(providers({ index: "130.47", rate: 4.14 }));
    await cleanupRuns();

    const outcome = await run(providers({ index: "129.9", rate: 4.14 }));

    expect(outcome.rowCount).toBe(1);
    expect((await realDollarIndex(getDb()))[0]?.value).toBe("129.90000000");
  });

  it.each([
    ["the index", { rate: 4.14 }, "usd_real_index", 0, "2026-12-22"],
    ["the rate", { index: "130.47" }, "EFFR", 1, undefined],
  ] as const)(
    "stores the other side and fails the run when %s fails, then retries it",
    async (_, answers, named, months, rateDate) => {
      const outcome = await run(providers(answers));

      expect(outcome.error).toContain(named);
      expect(await realDollarIndex(getDb())).toHaveLength(months);
      expect((await latestUsOvernightRate(getDb(), TODAY))?.date).toBe(rateDate);

      const retry = await run(providers({ index: "130.47", rate: 4.14 }));
      expect(retry).toMatchObject({ skipped: false, rowCount: 1 });
      expect(retry.error).toBeUndefined();
    },
  );

  it("skips a second run of the same day without reaching either provider", async () => {
    await run(providers({ index: "130.47", rate: 4.14 }));
    const fetchImpl = providers({ index: "129.9", rate: 4.0 });

    const outcome = await run(fetchImpl);

    expect(outcome).toMatchObject({ skipped: true, rowCount: 2 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("is deferred, unattempted, once its start deadline has passed", async () => {
    const db = getDb();
    const fetchImpl = providers({ index: "130.47", rate: 4.14 });

    const { outcome } = await runSessionBoundSource(
      db,
      "exchange_rate_context",
      [TODAY],
      MAX_DURATION_MS,
      () => ingestExchangeRateContext(db, TODAY, fetchImpl),
      Date.now(),
    );

    expect(outcome).toMatchObject({ pending: true, deferred: 1, rowCount: 0 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stays off the critical path", () => {
    expect(isOffCriticalPathSource("exchange_rate_context")).toBe(true);
  });
});

async function cleanupRuns(): Promise<void> {
  await getDb().delete(ingestionRuns).where(eq(ingestionRuns.source, "exchange_rate_context"));
}
