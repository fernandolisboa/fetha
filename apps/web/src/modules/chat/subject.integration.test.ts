import { tickerSchema } from "@fetha/contracts";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { candles, optionSeries } from "@/modules/market-data/schema";

import { readChatSubject } from "./subject";

const tag = crypto.randomUUID().slice(0, 4).toUpperCase();
const UNDERLYING = tickerSchema.parse(`ZCS${tag}3`);
const OPTION = tickerSchema.parse(`ZCS${tag}A30`);
const NOW = new Date("2026-12-22T15:00:00Z");

beforeAll(async () => {
  await upsertDailyCandles(getDb(), "2026-09-24", new Date("2026-09-24T20:00:00.000Z"), [
    cotahistStockRowSchema.parse({
      kind: "stock",
      session: "2026-09-24",
      ticker: UNDERLYING,
      open: "30.00",
      high: "31.00",
      low: "29.00",
      average: "30.00",
      close: "30.00",
      trades: 1,
      tradedQuantity: 100,
    }),
  ]);
  await getDb()
    .insert(optionSeries)
    .values({
      isin: `ISIN-${OPTION}`,
      ticker: OPTION,
      underlying: UNDERLYING,
      right: "call",
      strike: "30.00000000",
      expiry: "2027-01-15",
      style: "european",
      asOf: new Date("2026-09-24T13:00:00.000Z"),
    });
});

afterAll(async () => {
  await getDb().delete(optionSeries).where(eq(optionSeries.ticker, OPTION));
  await getDb().delete(candles).where(eq(candles.ticker, UNDERLYING));
});

describe("readChatSubject", () => {
  it("reads an asset with the newest close it has", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "asset", ticker: UNDERLYING }, NOW),
    ).resolves.toEqual({
      subject: { kind: "asset", ticker: UNDERLYING, underlying: UNDERLYING },
      newestClose: "2026-09-24",
    });
  });

  it("reads an option series with its underlying's newest close", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "option", ticker: OPTION }, NOW),
    ).resolves.toEqual({
      subject: { kind: "option", ticker: OPTION, underlying: UNDERLYING },
      newestClose: "2026-09-24",
    });
  });

  it.each([
    ["an option ticker asked as an asset", "asset", OPTION],
    ["an asset ticker asked as an option", "option", UNDERLYING],
  ] as const)("answers null for %s", async (_name, kind, ticker) => {
    await expect(readChatSubject(getDb(), { kind, ticker }, NOW)).resolves.toBeNull();
  });
});
