import { tickerSchema } from "@fetha/contracts";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertTradingSessions } from "@/modules/market-data/repositories/calendar-repository";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import {
  candles,
  ingestionRuns,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";

import { readChatSubject } from "./subject";

const tag = crypto.randomUUID().slice(0, 4).toUpperCase();
const UNDERLYING = tickerSchema.parse(`ZCS${tag}3`);
const OPTION = tickerSchema.parse(`ZCS${tag}A30`);
const NOW = new Date("2026-12-22T15:00:00Z");
// The calendar's newest closed session has no prices yet; the one before it has.
const [INGESTED, CLOSED_TODAY] = ["2099-12-21", "2099-12-22"] as const;
const EVENING = new Date(`${CLOSED_TODAY}T21:00:00.000Z`);

beforeAll(async () => {
  await upsertTradingSessions(
    getDb(),
    [INGESTED, CLOSED_TODAY].map((date) => ({
      date,
      open: `${date}T13:00:00.000Z`,
      close: `${date}T20:00:00.000Z`,
    })),
  );
  await getDb().insert(ingestionRuns).values({
    source: "cotahist",
    session: INGESTED,
    status: "succeeded",
    startedAt: new Date(),
  });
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
  await getDb().delete(ingestionRuns).where(eq(ingestionRuns.session, INGESTED));
  await getDb()
    .delete(tradingSessions)
    .where(inArray(tradingSessions.date, [INGESTED, CLOSED_TODAY]));
  await getDb().delete(optionSeries).where(eq(optionSeries.ticker, OPTION));
  await getDb().delete(candles).where(eq(candles.ticker, UNDERLYING));
});

describe("readChatSubject", () => {
  it("reads an asset with the market's newest ingested session, not its own candle's", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "asset", ticker: UNDERLYING }, NOW),
    ).resolves.toEqual({
      subject: { kind: "asset", ticker: UNDERLYING, underlying: UNDERLYING },
      newestClose: INGESTED,
    });
  });

  it("does not name a session closed today whose prices are not in", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "asset", ticker: UNDERLYING }, EVENING),
    ).resolves.toMatchObject({ newestClose: INGESTED });
  });

  it("reads an option series with the same market session", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "option", ticker: OPTION }, NOW),
    ).resolves.toEqual({
      subject: { kind: "option", ticker: OPTION, underlying: UNDERLYING },
      newestClose: INGESTED,
    });
  });

  it.each([
    ["an option ticker asked as an asset", "asset", OPTION],
    ["an asset ticker asked as an option", "option", UNDERLYING],
  ] as const)("answers null for %s", async (_name, kind, ticker) => {
    await expect(readChatSubject(getDb(), { kind, ticker }, NOW)).resolves.toBeNull();
  });
});
