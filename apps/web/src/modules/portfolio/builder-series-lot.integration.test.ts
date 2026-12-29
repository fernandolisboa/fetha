import { tickerSchema, type Ticker } from "@fetha/contracts";
import { between, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { ibovespa } from "@/modules/market-data";
import { optionSeries, tradingSessions } from "@/modules/market-data/schema";

import { builderSeriesLot } from "./builder-series-lot";

const EXPIRY = "2097-03-15";
const NOW = new Date("2097-03-01T15:00:00.000Z");

const tickers: string[] = [];

async function seed(right: "call" | "put", index?: Ticker) {
  const root = `Z${crypto.randomUUID().replace(/-/g, "").slice(0, 3).toUpperCase()}`;
  const underlying = index ?? tickerSchema.parse(`${root}4`);
  const ticker = tickerSchema.parse(`${root}C40`);
  tickers.push(ticker);
  const db = getDb();
  await db
    .insert(tradingSessions)
    .values({
      date: EXPIRY,
      open: new Date(`${EXPIRY}T13:00:00.000Z`),
      close: new Date(`${EXPIRY}T20:00:00.000Z`),
    })
    .onConflictDoNothing();
  await db.insert(optionSeries).values({
    isin: `ISIN-${ticker}`,
    ticker,
    underlying,
    right,
    strike: "40",
    expiry: EXPIRY,
    style: "european",
    asOf: new Date("2097-01-02T20:00:00.000Z"),
  });
  return { underlying, ticker };
}

afterEach(async () => {
  const db = getDb();
  for (const ticker of tickers.splice(0)) {
    await db.delete(optionSeries).where(eq(optionSeries.ticker, ticker));
  }
  await db.delete(tradingSessions).where(between(tradingSessions.date, EXPIRY, EXPIRY));
});

describe("builderSeriesLot", () => {
  it.each([
    ["call", "long-call"],
    ["put", "long-put"],
  ] as const)("opens a %s as %s with 100 of the series bought", async (right, structureId) => {
    const { underlying, ticker } = await seed(right);

    const lot = await builderSeriesLot(
      getDb(),
      { serie: ticker.toLowerCase(), ticker: underlying },
      NOW,
    );

    expect(lot).toEqual({
      underlying,
      structureId,
      legs: [{ role: right, side: "buy", ticker, quantity: 100 }],
    });
  });

  it("opens an index option with one contract", async () => {
    const { ticker } = await seed("call", ibovespa.ticker);

    const lot = await builderSeriesLot(getDb(), { serie: ticker, ticker: undefined }, NOW);

    expect(lot?.legs[0]?.quantity).toBe(1);
  });

  it("takes the underlying from the series when none is given", async () => {
    const { underlying, ticker } = await seed("call");

    const lot = await builderSeriesLot(getDb(), { serie: ticker, ticker: undefined }, NOW);

    expect(lot?.underlying).toBe(underlying);
  });

  it("ignores an unknown, malformed, expired or foreign series", async () => {
    const { ticker } = await seed("call");
    const db = getDb();
    const open = (serie: unknown, now = NOW) =>
      builderSeriesLot(db, { serie, ticker: undefined }, now);

    expect(await open("ZZZZC99")).toBeNull();
    expect(await open("not a ticker")).toBeNull();
    expect(await open([ticker])).toBeNull();
    expect(await open(undefined)).toBeNull();
    expect(await open(ticker, new Date(`${EXPIRY}T20:00:00.000Z`))).toBeNull();
    expect(
      await builderSeriesLot(db, { serie: ticker, ticker: tickerSchema.parse("PETR4") }, NOW),
    ).toBeNull();
  });
});
