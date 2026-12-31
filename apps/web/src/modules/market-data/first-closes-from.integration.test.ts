import { inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { sessionDateSchema, tickerSchema } from "@fetha/contracts";

import { getDb } from "@/db/client";

import { cotahistStockRowSchema } from "./adapters/cotahist/schema";
import { firstClosesFrom, upsertDailyCandles } from "./repositories/candle-repository";
import { candles } from "./schema";

const TICKERS = ["FCFA3", "FCFB3", "FCFC3"];

afterEach(async () => {
  await getDb().delete(candles).where(inArray(candles.ticker, TICKERS));
});

async function seed(ticker: string, session: string, close: string): Promise<void> {
  await upsertDailyCandles(getDb(), session, new Date(`${session}T21:00:00.000Z`), [
    cotahistStockRowSchema.parse({
      kind: "stock",
      session,
      ticker,
      open: close,
      high: close,
      low: close,
      average: close,
      close,
      trades: 10,
      tradedQuantity: 100,
    }),
  ]);
}

const wanted = (ticker: string, from: string) => ({
  ticker: tickerSchema.parse(ticker),
  from: sessionDateSchema.parse(from),
});

describe("firstClosesFrom", () => {
  it("returns each pair's first close on or after its date, skipping pairs with none", async () => {
    await seed("FCFA3", "2026-05-11", "10.000000");
    await seed("FCFA3", "2026-05-13", "11.000000");
    await seed("FCFA3", "2026-06-01", "12.000000");
    await seed("FCFB3", "2026-05-11", "20.000000");

    const rows = await firstClosesFrom(getDb(), [
      wanted("FCFA3", "2026-05-11"),
      wanted("FCFA3", "2026-05-12"),
      wanted("FCFB3", "2026-05-12"),
      wanted("FCFC3", "2026-05-11"),
    ]);

    expect(
      rows
        .map(({ ticker, from, session, asOf, close }) => [
          ticker,
          from,
          session,
          asOf.toISOString(),
          close,
        ])
        .sort(),
    ).toEqual([
      ["FCFA3", "2026-05-11", "2026-05-11", "2026-05-11T21:00:00.000Z", "10.000000"],
      ["FCFA3", "2026-05-12", "2026-05-13", "2026-05-13T21:00:00.000Z", "11.000000"],
    ]);
  });

  it("returns nothing for nothing wanted", async () => {
    expect(await firstClosesFrom(getDb(), [])).toEqual([]);
  });
});
