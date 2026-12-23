import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { between, eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { loadClosingChain } from "./closing-chain";
import { ensureMonthlyPartition } from "./repositories/partitions";
import { ingestionRuns, optionDailyPrices, optionSeries, tradingSessions } from "./schema";

const SESSION = sessionDateSchema.parse("2098-12-22");
const PREVIOUS = "2098-12-19";
const EXPIRY = "2099-01-16";
const CLOSE = decimalStringSchema.parse("40.80");
const NOW = new Date("2098-12-23T12:00:00.000Z");

const underlyings: string[] = [];
const seriesTickers: string[] = [];
const runIds: string[] = [];

function uniqueRoot(): string {
  return `Z${crypto.randomUUID().replace(/-/g, "").slice(0, 3).toUpperCase()}`;
}

function newUnderlying(root: string) {
  const underlying = tickerSchema.parse(`${root}4`);
  underlyings.push(underlying);
  return underlying;
}

async function seedCalendar() {
  const rows: (typeof tradingSessions.$inferInsert)[] = [];
  const cursor = new Date(`${PREVIOUS}T00:00:00.000Z`);
  while (cursor.toISOString().slice(0, 10) <= EXPIRY) {
    const date = cursor.toISOString().slice(0, 10);
    if (![0, 6].includes(cursor.getUTCDay())) {
      rows.push({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  await getDb().insert(tradingSessions).values(rows).onConflictDoNothing();
}

async function seedSeries(
  underlying: string,
  series: { ticker: string; right: "call" | "put"; strike: string; expiry?: string },
) {
  seriesTickers.push(series.ticker);
  await getDb()
    .insert(optionSeries)
    .values({
      isin: `ISIN-${series.ticker}-${series.expiry ?? EXPIRY}`,
      underlying,
      expiry: EXPIRY,
      style: "european",
      asOf: new Date("2098-11-10T20:00:00.000Z"),
      ...series,
    });
}

async function seedPrice(price: {
  ticker: string;
  right: "call" | "put";
  strike: string;
  close: string | null;
  trades: number;
  session?: string;
  expiry?: string;
}) {
  const session = price.session ?? SESSION;
  await ensureMonthlyPartition(getDb(), "option_daily_prices", session);
  await getDb()
    .insert(optionDailyPrices)
    .values({
      expiry: EXPIRY,
      asOf: new Date(`${session}T20:00:00.000Z`),
      average: price.close,
      tradedQuantity: price.trades * 100,
      ...price,
      session,
    });
}

afterEach(async () => {
  const db = getDb();
  if (seriesTickers.length > 0) {
    await db
      .delete(optionDailyPrices)
      .where(inArray(optionDailyPrices.ticker, seriesTickers.splice(0)));
  }
  for (const underlying of underlyings.splice(0)) {
    await db.delete(optionSeries).where(eq(optionSeries.underlying, underlying));
  }
  for (const id of runIds.splice(0)) {
    await db.delete(ingestionRuns).where(eq(ingestionRuns.id, id));
  }
  await db.delete(tradingSessions).where(between(tradingSessions.date, PREVIOUS, EXPIRY));
});

describe("loadClosingChain", () => {
  it("shows a series at the strike it traded under, not the registry's stale one", async () => {
    const root = uniqueRoot();
    const underlying = newUnderlying(root);
    await seedCalendar();
    await seedSeries(underlying, { ticker: `${root}A410`, right: "call", strike: "41.20" });
    await seedPrice({
      ticker: `${root}A410`,
      right: "call",
      strike: "40.94",
      close: "1.10",
      trades: 12,
    });

    const chain = await loadClosingChain(
      getDb(),
      underlying,
      { session: SESSION, close: CLOSE },
      NOW,
    );

    expect(chain.expiries).toHaveLength(1);
    expect(chain.expiries[0]).toMatchObject({
      expiry: EXPIRY,
      rungs: [
        {
          strike: "40.94000000",
          call: { ticker: `${root}A410`, close: "1.100000" },
          put: null,
          nearest: true,
        },
      ],
    });
  });

  it("never shows an earlier session's price, an untraded row or another asset's series", async () => {
    const root = uniqueRoot();
    const other = uniqueRoot();
    const underlying = newUnderlying(root);
    const otherUnderlying = newUnderlying(other);
    await seedCalendar();
    for (const [owner, ticker] of [
      [underlying, `${root}A400`],
      [underlying, `${root}A405`],
      [underlying, `${root}M410`],
      [otherUnderlying, `${other}A410`],
    ] as const) {
      await seedSeries(owner, { ticker, right: "call", strike: "41.00" });
    }
    const call = { right: "call", strike: "41.00", close: "1.10", trades: 5 } as const;
    await seedPrice({ ...call, ticker: `${root}A400`, session: PREVIOUS });
    await seedPrice({ ...call, ticker: `${root}A405`, close: null, trades: 0 });
    await seedPrice({ ...call, ticker: `${root}M410`, right: "put", close: "0.90" });
    await seedPrice({ ...call, ticker: `${other}A410` });

    const chain = await loadClosingChain(
      getDb(),
      underlying,
      { session: SESSION, close: CLOSE },
      NOW,
    );

    expect(chain.expiries.flatMap(({ rungs }) => rungs)).toEqual([
      {
        strike: "41.00000000",
        call: null,
        put: { ticker: `${root}M410`, close: "0.900000" },
        nearest: true,
      },
    ]);
  });

  it("does not take a weekly for the month's monthly when it is the last expiry that traded", async () => {
    const root = uniqueRoot();
    const underlying = newUnderlying(root);
    await seedCalendar();
    const weekly = {
      ticker: `${root}A410W2`,
      right: "call",
      strike: "41.00",
      expiry: "2099-01-09",
    };
    await seedSeries(underlying, { ...weekly, right: "call" });
    await seedPrice({ ...weekly, right: "call", close: "1.10", trades: 5 });

    const chain = await loadClosingChain(
      getDb(),
      underlying,
      { session: SESSION, close: CLOSE },
      NOW,
    );

    expect(chain).toMatchObject({ listed: true, expiries: [] });
  });

  it("does not read a reused ticker's price as another cycle's", async () => {
    const root = uniqueRoot();
    const underlying = newUnderlying(root);
    await seedCalendar();
    await seedSeries(underlying, {
      ticker: `${root}A410`,
      right: "call",
      strike: "41.00",
      expiry: "2098-01-17",
    });
    await seedPrice({
      ticker: `${root}A410`,
      right: "call",
      strike: "41.00",
      close: "1.10",
      trades: 5,
    });

    const chain = await loadClosingChain(
      getDb(),
      underlying,
      { session: SESSION, close: CLOSE },
      NOW,
    );

    expect(chain).toMatchObject({ listed: false, expiries: [] });
  });

  it("tells an asset with no listed options from one whose options did not trade", async () => {
    const root = uniqueRoot();
    const underlying = newUnderlying(root);
    const bare = tickerSchema.parse(`${uniqueRoot()}3`);
    await seedSeries(underlying, { ticker: `${root}A410`, right: "call", strike: "41.00" });

    const close = { session: SESSION, close: CLOSE };
    expect(await loadClosingChain(getDb(), underlying, close, NOW)).toMatchObject({
      listed: true,
      expiries: [],
    });
    expect(await loadClosingChain(getDb(), bare, close, NOW)).toMatchObject({
      listed: false,
      expiries: [],
    });
  });

  it("says since when the registry trails the chain, and nothing once it caught up", async () => {
    const underlying = newUnderlying(uniqueRoot());
    const close = { session: SESSION, close: CLOSE };
    const run = async (session: string) => {
      const [row] = await getDb()
        .insert(ingestionRuns)
        .values({
          source: "instruments",
          session,
          status: "succeeded",
          startedAt: new Date(`${session}T22:00:00.000Z`),
        })
        .returning({ id: ingestionRuns.id });
      if (row) runIds.push(row.id);
    };

    await run("2098-11-12");
    expect((await loadClosingChain(getDb(), underlying, close, NOW)).registryBehindSince).toBe(
      "2098-11-12",
    );
    await run(SESSION);
    expect(
      (await loadClosingChain(getDb(), underlying, close, NOW)).registryBehindSince,
    ).toBeNull();
  });
});
