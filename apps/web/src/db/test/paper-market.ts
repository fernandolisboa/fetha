import { eq, inArray } from "drizzle-orm";
import { tickerSchema, type Ticker } from "@fetha/contracts";
import { vi } from "vitest";

import type { Database } from "@/db/client";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { ensureMonthlyPartition } from "@/modules/market-data/repositories/partitions";
import {
  candles,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";

export interface PaperMarketCall {
  ticker: string;
  strike: string;
  close: string;
}

export interface PaperMarket {
  underlying: Ticker;
  sessions: string[];
  // The session the option closes are recorded on, and where the clock starts.
  tradeDay: string;
  expiry: string;
  cleanup: () => Promise<void>;
}

function businessDays(startIso: string, count: number): string[] {
  const days: string[] = [];
  const cursor = new Date(`${startIso}T00:00:00.000Z`);
  while (days.length < count) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function randomUnderlying(letter: string): Ticker {
  const random = crypto
    .randomUUID()
    .replace(/[^a-f]/g, "")
    .slice(0, 3)
    .toUpperCase();
  return tickerSchema.parse(`${letter}${random.padEnd(3, "X")}3`);
}

// Ten 1988 sessions with the underlying at 30 (35 on the expiry, the eighth session) and each
// call's close recorded on the third: the paper entry window (docs/adr/0085 "Paper fills") reads
// the clock, so `afterCloseOf` moves `Date` past a session's close. 1988 keeps clear of every other
// fixture's calendar.
export async function seedPaperMarket(
  db: Database,
  underlying: Ticker,
  calls: (sessions: string[]) => PaperMarketCall[],
): Promise<PaperMarket> {
  const sessions = businessDays("1988-03-01", 10);
  const tradeDay = sessions[2] ?? "";
  const expiry = sessions[7] ?? "";
  await db
    .insert(tradingSessions)
    .values(
      sessions.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    )
    .onConflictDoNothing();
  for (const session of sessions) {
    const close = session === expiry ? "35.000000" : "30.000000";
    await upsertDailyCandles(db, session, new Date(`${session}T20:00:00.000Z`), [
      cotahistStockRowSchema.parse({
        kind: "stock",
        session,
        ticker: underlying,
        open: close,
        high: close,
        low: close,
        average: close,
        close,
        trades: 100,
        tradedQuantity: 10000,
      }),
    ]);
  }
  const listed = calls(sessions);
  if (listed.length > 0) {
    await db.insert(optionSeries).values(
      listed.map((call) => ({
        isin: `ISIN-${call.ticker}`,
        ticker: call.ticker,
        underlying,
        right: "call",
        strike: call.strike,
        expiry,
        style: "european",
        asOf: new Date(`${sessions[0] ?? ""}T13:00:00.000Z`),
      })),
    );
    await ensureMonthlyPartition(db, "option_daily_prices", tradeDay);
    await db.insert(optionDailyPrices).values(
      listed.map((call) => ({
        ticker: call.ticker,
        session: tradeDay,
        asOf: new Date(`${tradeDay}T20:00:00.000Z`),
        right: "call",
        strike: call.strike,
        expiry,
        average: call.close,
        close: call.close,
        trades: 10,
        tradedQuantity: 1000,
      })),
    );
  }
  return {
    underlying,
    sessions,
    tradeDay,
    expiry,
    cleanup: async () => {
      vi.useRealTimers();
      await db.delete(candles).where(eq(candles.ticker, underlying));
      const tickers = listed.map((call) => call.ticker);
      if (tickers.length > 0) {
        await db.delete(optionDailyPrices).where(inArray(optionDailyPrices.ticker, tickers));
        await db.delete(optionSeries).where(inArray(optionSeries.ticker, tickers));
      }
      await db.delete(tradingSessions).where(inArray(tradingSessions.date, sessions));
    },
  };
}

export function afterCloseOf(session: string): void {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${session}T21:00:00.000Z`) });
}

export function duringSession(session: string): void {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${session}T15:00:00.000Z`) });
}
