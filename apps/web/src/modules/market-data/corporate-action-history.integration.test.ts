import { eq, inArray, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { cotahistStockRowSchema } from "./adapters/cotahist/schema";
import {
  corporateActionHistorySchema,
  loadCorporateActionHistory,
} from "./corporate-action-history";
import { withSourceLock } from "./repositories/advisory-lock";
import { upsertDailyCandles } from "./repositories/candle-repository";
import {
  candles,
  corporateActionFactors,
  impliedVolatilityIndexPoints,
  optionSeries,
  optionSeriesStrikes,
  tradingSessions,
} from "./schema";

const BEFORE = "2098-03-03";
const EX = "2098-03-04";
const SESSIONS = [BEFORE, EX];
const SPLIT = "ZCHSPL3";
const LATE = "ZCHLAT3";
const TICKERS = [SPLIT, LATE];

function at(session: string, hour: string): Date {
  return new Date(`${session}T${hour}:00:00.000Z`);
}

async function seedCandle(ticker: string, session: string, price: string): Promise<void> {
  await upsertDailyCandles(getDb(), session, at(session, "20"), [
    cotahistStockRowSchema.parse({
      kind: "stock",
      session,
      ticker,
      open: price,
      high: price,
      low: price,
      average: price,
      close: price,
      trades: 1,
      tradedQuantity: 100,
    }),
  ]);
}

async function seedOptionEpoch(underlying: string, asOf: Date): Promise<void> {
  const ticker = `${underlying.slice(0, 4)}${underlying.slice(4, 6)}C10`;
  const series = { ticker, expiry: "2098-12-19", right: "call", strike: "10.00000000", asOf };
  await getDb()
    .insert(optionSeries)
    .values({ ...series, isin: `ISIN-${ticker}`, underlying, style: "european" });
  await getDb().insert(optionSeriesStrikes).values(series);
}

async function seedIvPoints(): Promise<void> {
  await getDb()
    .insert(impliedVolatilityIndexPoints)
    .values(
      TICKERS.map((underlying) => ({
        underlying,
        session: BEFORE,
        asOf: at(BEFORE, "20"),
        impliedVolatility: "0.30000000",
        method: "atm_30d_variance_interpolated",
      })),
    );
}

async function staleUnderlyings(): Promise<string[]> {
  const rows = await getDb()
    .select()
    .from(impliedVolatilityIndexPoints)
    .where(inArray(impliedVolatilityIndexPoints.underlying, TICKERS));
  return rows.filter((row) => row.stale).map((row) => row.underlying);
}

function storedFactors() {
  return getDb()
    .select()
    .from(corporateActionFactors)
    .where(inArray(corporateActionFactors.ticker, TICKERS))
    .orderBy(corporateActionFactors.ticker);
}

async function clear(): Promise<void> {
  const db = getDb();
  await db
    .delete(impliedVolatilityIndexPoints)
    .where(inArray(impliedVolatilityIndexPoints.underlying, TICKERS));
  const series = await db
    .delete(optionSeries)
    .where(inArray(optionSeries.underlying, TICKERS))
    .returning({ ticker: optionSeries.ticker });
  for (const { ticker } of series) {
    await db.delete(optionSeriesStrikes).where(eq(optionSeriesStrikes.ticker, ticker));
  }
  await db.delete(corporateActionFactors).where(inArray(corporateActionFactors.ticker, TICKERS));
  await db.delete(candles).where(inArray(candles.ticker, TICKERS));
  await db.delete(tradingSessions).where(inArray(tradingSessions.date, SESSIONS));
}

function row(ticker: string, sharesAfter: string, exDate = EX) {
  return {
    ticker,
    exDate,
    sharesBefore: "1",
    sharesAfter,
    event: "split",
    source: "issuer-notice",
  };
}

const rows = corporateActionHistorySchema.parse([row(SPLIT, "2"), row(LATE, "4")]);

let lines: string[] = [];
const log = (line: string) => {
  lines.push(line);
};

const load = (dryRun = false) => loadCorporateActionHistory(getDb(), rows, { dryRun, log });

describe("loadCorporateActionHistory", () => {
  beforeEach(async () => {
    await clear();
    lines = [];
    await getDb()
      .insert(tradingSessions)
      .values(SESSIONS.map((date) => ({ date, open: at(date, "13"), close: at(date, "20") })));
    await seedCandle(SPLIT, BEFORE, "80.00");
    await seedCandle(SPLIT, EX, "41.00");
    await seedCandle(LATE, EX, "10.00");
  });
  afterEach(clear);

  it("inserts the missing rows with the ex-date session's open as asOf", async () => {
    const summary = await load();

    expect(summary).toEqual({
      rows: 2,
      inserted: 2,
      alreadyStored: 0,
      keptDifferent: 0,
      ivIndexTickersMarked: 0,
    });
    expect(await storedFactors()).toMatchObject([
      { ticker: LATE, exDate: EX, factor: "0.25000000", asOf: at(EX, "13") },
      { ticker: SPLIT, exDate: EX, factor: "0.50000000", asOf: at(EX, "13") },
    ]);
  });

  it("writes nothing in a dry run and logs one line per new row with the price ratio", async () => {
    await seedOptionEpoch(SPLIT, at(BEFORE, "20"));
    await seedIvPoints();

    const summary = await load(true);

    expect(summary).toMatchObject({ inserted: 2, ivIndexTickersMarked: 1 });
    expect(await storedFactors()).toEqual([]);
    expect(await staleUnderlyings()).toEqual([]);
    expect(lines).toEqual([
      `${SPLIT} ${EX} factor 0.50000000 (split): price ratio 0.5125`,
      `${LATE} ${EX} factor 0.25000000 (split): no candle on one side`,
    ]);
  });

  it("marks a price ratio more than 15% away from the factor and still inserts the row", async () => {
    await seedCandle(SPLIT, EX, "47.00");

    const summary = await load();

    expect(summary.inserted).toBe(2);
    expect(lines[0]).toBe(
      `${SPLIT} ${EX} factor 0.50000000 (split): price ratio 0.5875, over 15% from the factor`,
    );
  });

  it("takes the last candle before and the first on or after the ex-date", async () => {
    await seedCandle(SPLIT, "2098-02-27", "500.00");
    await seedCandle(SPLIT, "2098-03-05", "1.00");

    await load(true);

    expect(lines[0]).toContain("price ratio 0.5125");
  });

  it("is a no-op on a second run", async () => {
    await load();
    const first = await storedFactors();
    lines = [];

    const summary = await load();

    expect(summary).toMatchObject({ inserted: 0, alreadyStored: 2, keptDifferent: 0 });
    expect(await storedFactors()).toEqual(first);
    expect(lines).toEqual([]);
  });

  it("leaves a different stored factor, a neutral one included, untouched and reports it", async () => {
    await getDb()
      .insert(corporateActionFactors)
      .values({ ticker: SPLIT, exDate: EX, asOf: at(EX, "13"), factor: "1" });

    const summary = await load();

    expect(summary).toMatchObject({ inserted: 1, alreadyStored: 0, keptDifferent: 1 });
    expect((await storedFactors())[1]?.factor).toBe("1.00000000");
    expect(lines).toContain(
      `${SPLIT} ${EX}: kept the stored factor 1.00000000, table has 0.50000000`,
    );
  });

  it("does not overwrite a row the form commits while the load is running", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let written = () => {};
    const inserted = new Promise<void>((resolve) => {
      written = resolve;
    });
    const form = getDb().transaction(async (tx) => {
      await tx
        .insert(corporateActionFactors)
        .values({ ticker: SPLIT, exDate: EX, asOf: at(EX, "13"), factor: "1" });
      written();
      await held;
    });
    await inserted;

    const loading = load();
    await expect
      .poll(async () => {
        const result = await getDb().execute<{ waiting: number }>(
          sql`select count(*)::int as waiting from pg_locks where not granted and relation = 'corporate_action_factors'::regclass`,
        );
        return result.rows[0]?.waiting;
      })
      .toBeGreaterThan(0);
    release();
    await form;

    expect(await loading).toMatchObject({ inserted: 1, keptDifferent: 1 });
    expect((await storedFactors())[1]?.factor).toBe("1.00000000");
  });

  it.each(["instruments", "cotahist", "iv_index"] as const)(
    "waits for a nightly %s run in progress",
    async (source) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let running = () => {};
      const started = new Promise<void>((resolve) => {
        running = resolve;
      });
      const nightly = withSourceLock(getDb(), source, async () => {
        running();
        await held;
      });
      await started;

      const loading = load();
      await expect
        .poll(async () => {
          const result = await getDb().execute<{ waiting: number }>(
            sql`select count(*)::int as waiting from pg_locks where not granted and locktype = 'advisory'`,
          );
          return result.rows[0]?.waiting;
        })
        .toBeGreaterThan(0);
      expect(await storedFactors()).toEqual([]);
      release();
      await nightly;

      expect(await loading).toMatchObject({ inserted: 2 });
    },
  );

  it("aborts before writing, listing every non-session ex-date and unknown ticker", async () => {
    const bad = corporateActionHistorySchema.parse([
      row(SPLIT, "2"),
      row(LATE, "4", "2098-03-08"),
      row("ZCHNOP3", "2"),
    ]);

    const failure = loadCorporateActionHistory(getDb(), bad, { dryRun: false, log });

    await expect(failure).rejects.toThrow(`${LATE} 2098-03-08: not a trading session`);
    await expect(failure).rejects.toThrow(`ZCHNOP3 ${EX}: no stored daily candle`);
    expect(await storedFactors()).toEqual([]);
  });

  it("marks IV points stale only for a ticker with a strike epoch older than the ex-date's open", async () => {
    await seedOptionEpoch(SPLIT, at(BEFORE, "20"));
    await seedOptionEpoch(LATE, at(EX, "13"));
    await seedIvPoints();

    const summary = await load();

    expect(summary.ivIndexTickersMarked).toBe(1);
    expect(await staleUnderlyings()).toEqual([SPLIT]);
  });
});
