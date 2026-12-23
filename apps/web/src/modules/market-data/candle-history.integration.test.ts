import { strToU8, zipSync } from "fflate";
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { loadCandleHistory } from "./candle-history";
import { upsertTradingSessions } from "./repositories/calendar-repository";
import { candles, ingestionRuns, tradingSessions } from "./schema";

const FROM = "2033-03-01";
const TO = "2033-03-02";

function quotation(date: string, ticker: string): string {
  const price = "0000000001000";
  const head = `01${date.replaceAll("-", "")}02${ticker.padEnd(12)}010`.padEnd(56);
  const prices = price.repeat(5).padEnd(147 - 56);
  return `${head}${prices}00001000000000000000100`.padEnd(210) + "0000001".padEnd(35);
}

function fetchOf(lines: string[]): typeof fetch {
  const content = ["00".padEnd(245), ...lines, "99".padEnd(245)].join("\r\n");
  const zip = zipSync({ "COTAHIST_A2033.TXT": strToU8(content) });
  return () => Promise.resolve(new Response(zip as BodyInit));
}

const file = fetchOf([
  quotation(FROM, "HSTA3"),
  quotation(FROM, "IBOV11"),
  quotation(TO, "HSTA3"),
  quotation(TO, "HSTB3"),
]);

const request = { from: FROM, to: TO, dryRun: false };
const options = { fetchImpl: file, log: () => undefined };

function storedCandles() {
  return getDb()
    .select({ ticker: candles.ticker, session: candles.session, asOf: candles.asOf })
    .from(candles)
    .where(and(gte(candles.session, FROM), lte(candles.session, TO)))
    .orderBy(asc(candles.session), asc(candles.ticker));
}

async function clear(): Promise<void> {
  const db = getDb();
  await db.delete(candles).where(and(gte(candles.session, FROM), lte(candles.session, TO)));
  await db
    .delete(tradingSessions)
    .where(and(gte(tradingSessions.date, FROM), lte(tradingSessions.date, TO)));
}

describe("loadCandleHistory", () => {
  beforeEach(async () => {
    await clear();
    await upsertTradingSessions(
      getDb(),
      [FROM, TO].map((date) => ({
        date,
        open: `${date}T13:00:00.000Z`,
        close: `${date}T20:00:00.000Z`,
      })),
    );
  });
  afterEach(clear);

  it("inserts the stock candles at the session's close, without the index or an ingestion run", async () => {
    const summary = await loadCandleHistory(getDb(), request, options);

    expect(summary).toMatchObject({
      sessions: 2,
      rowsRead: 3,
      rowsInserted: 3,
      rowsAlreadyStored: 0,
    });
    expect(await storedCandles()).toEqual([
      { ticker: "HSTA3", session: FROM, asOf: new Date(`${FROM}T20:00:00.000Z`) },
      { ticker: "HSTA3", session: TO, asOf: new Date(`${TO}T20:00:00.000Z`) },
      { ticker: "HSTB3", session: TO, asOf: new Date(`${TO}T20:00:00.000Z`) },
    ]);
    const [runs] = await getDb()
      .select({ count: sql<number>`count(*)::int` })
      .from(ingestionRuns)
      .where(eq(ingestionRuns.session, FROM));
    expect(runs?.count).toBe(0);
  });

  it("writes nothing in a dry run and reports what would be new", async () => {
    const summary = await loadCandleHistory(getDb(), { ...request, dryRun: true }, options);

    expect(summary).toMatchObject({ rowsRead: 3, rowsInserted: 3, rowsAlreadyStored: 0 });
    expect(await storedCandles()).toEqual([]);
  });

  it("inserts nothing on a second run", async () => {
    await loadCandleHistory(getDb(), request, options);
    const summary = await loadCandleHistory(getDb(), request, options);

    expect(summary).toMatchObject({ rowsRead: 3, rowsInserted: 0, rowsAlreadyStored: 3 });
  });

  it("aborts before writing when a calendar session is not in the file", async () => {
    const onlyFirst = { ...options, fetchImpl: fetchOf([quotation(FROM, "HSTA3")]) };

    await expect(loadCandleHistory(getDb(), request, onlyFirst)).rejects.toThrow(
      `not in the file: [${TO}]`,
    );
    expect(await storedCandles()).toEqual([]);
  });

  it("aborts before writing when a session of the file is not in the calendar", async () => {
    await getDb().delete(tradingSessions).where(eq(tradingSessions.date, TO));

    await expect(loadCandleHistory(getDb(), request, options)).rejects.toThrow(
      `not in the calendar: [${TO}]`,
    );
    expect(await storedCandles()).toEqual([]);
  });

  it("refuses to start when the new rows would pass the size limit", async () => {
    await expect(
      loadCandleHistory(getDb(), request, { ...options, maxDatabaseBytes: 1 }),
    ).rejects.toThrow("refusing to load");
    expect(await storedCandles()).toEqual([]);
  });
});
