import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { tickerSchema, type Ticker } from "@fetha/contracts";
import { vi } from "vitest";

import type { Database } from "@/db/client";
import { ensureMonthlyPartition } from "@/modules/market-data/repositories/partitions";
import {
  candles,
  corporateActionFactors,
  macroPoints,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";

import { randomUnderlying } from "./paper-market";

export const IBOV = tickerSchema.parse("IBOV11");

export interface BackdatedOptionSpec {
  ticker: string;
  right: "call" | "put";
  strike: string;
  expiryIndex: number;
  // Session index -> that session's close; a session absent here did not trade.
  closes: ReadonlyMap<number, string>;
}

export interface BackdatedMarketSpec {
  start: string;
  // One close per session; null leaves that session without a candle.
  closes: readonly (string | null)[];
  ibov?: readonly string[];
  cdi?: string;
  options?: readonly BackdatedOptionSpec[];
  factors?: readonly { exIndex: number; factor: string }[];
  underlying?: Ticker;
  // The sessions of the calendar, when they are not the business days from `start`.
  sessions?: readonly string[];
}

export interface BackdatedMarket {
  underlying: Ticker;
  sessions: string[];
  cleanup: () => Promise<void>;
}

export function businessDays(startIso: string, count: number): string[] {
  const days: string[] = [];
  const cursor = new Date(`${startIso}T00:00:00.000Z`);
  while (days.length < count) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export const openOf = (session: string) => new Date(`${session}T13:00:00.000Z`);
export const closeOf = (session: string) => new Date(`${session}T20:00:00.000Z`);

async function ensurePartitions(
  db: Database,
  table: "candles" | "option_daily_prices",
  days: string[],
) {
  for (const month of new Set(days.map((day) => `${day.slice(0, 7)}-01`))) {
    await ensureMonthlyPartition(db, table, month);
  }
}

// Sessions 13:00Z to 20:00Z on business days from `start`, the underlying's candles stamped at
// each close, CDI dated each session (visible at the next open, as SGS is), IBOV11 when given.
export async function seedBackdatedMarket(
  db: Database,
  spec: BackdatedMarketSpec,
): Promise<BackdatedMarket> {
  const underlying = spec.underlying ?? randomUnderlying("W");
  const sessions = [...(spec.sessions ?? businessDays(spec.start, spec.closes.length))];
  const first = sessions[0] ?? "";
  const last = sessions.at(-1) ?? "";
  await db
    .insert(tradingSessions)
    .values(sessions.map((date) => ({ date, open: openOf(date), close: closeOf(date) })))
    .onConflictDoNothing();
  await ensurePartitions(db, "candles", sessions);

  const candleRows = (ticker: string, closes: readonly (string | null)[]) =>
    sessions.flatMap((session, index) => {
      const close = closes[index];
      if (close === null || close === undefined) return [];
      return [
        {
          ticker,
          timeframe: "1d",
          session,
          asOf: closeOf(session),
          open: close,
          high: close,
          low: close,
          close,
          tradedQuantity: 10000,
        },
      ];
    });
  await db.insert(candles).values(candleRows(underlying, spec.closes));
  if (spec.ibov) await db.insert(candles).values(candleRows(IBOV, spec.ibov));

  if (spec.cdi) {
    const rate = spec.cdi;
    await db.insert(macroPoints).values(
      sessions.slice(0, -1).map((date, index) => ({
        series: "cdi",
        date,
        asOf: openOf(sessions[index + 1] ?? date),
        annualRate: rate,
      })),
    );
  }

  const options = spec.options ?? [];
  if (options.length > 0) {
    await db.insert(optionSeries).values(
      options.map((option) => ({
        isin: `ISIN-${option.ticker}`,
        ticker: option.ticker,
        underlying,
        right: option.right,
        strike: option.strike,
        expiry: sessions[option.expiryIndex] ?? last,
        style: "european",
        asOf: openOf(first),
      })),
    );
    await ensurePartitions(db, "option_daily_prices", sessions);
    const priceRows = options.flatMap((option) =>
      [...option.closes].map(([index, close]) => ({
        ticker: option.ticker,
        session: sessions[index] ?? first,
        asOf: closeOf(sessions[index] ?? first),
        right: option.right,
        strike: option.strike,
        expiry: sessions[option.expiryIndex] ?? last,
        average: close,
        close,
        trades: 10,
        tradedQuantity: 1000,
      })),
    );
    for (let start = 0; start < priceRows.length; start += 1000) {
      await db.insert(optionDailyPrices).values(priceRows.slice(start, start + 1000));
    }
  }

  for (const { exIndex, factor } of spec.factors ?? []) {
    const exDate = sessions[exIndex] ?? first;
    await db
      .insert(corporateActionFactors)
      .values({ ticker: underlying, exDate, asOf: openOf(exDate), factor });
  }

  return {
    underlying,
    sessions,
    cleanup: async () => {
      vi.useRealTimers();
      await db.delete(candles).where(eq(candles.ticker, underlying));
      await db
        .delete(candles)
        .where(
          and(eq(candles.ticker, IBOV), gte(candles.session, first), lte(candles.session, last)),
        );
      await db
        .delete(macroPoints)
        .where(and(gte(macroPoints.date, first), lte(macroPoints.date, last)));
      await db.delete(corporateActionFactors).where(eq(corporateActionFactors.ticker, underlying));
      const tickers = options.map((option) => option.ticker);
      if (tickers.length > 0) {
        await db.delete(optionDailyPrices).where(inArray(optionDailyPrices.ticker, tickers));
        await db.delete(optionSeries).where(inArray(optionSeries.ticker, tickers));
      }
      await db.delete(tradingSessions).where(inArray(tradingSessions.date, sessions));
    },
  };
}

export function clockAfterCloseOf(session: string): void {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${session}T21:00:00.000Z`) });
}
