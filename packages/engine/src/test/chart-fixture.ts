import Decimal from "decimal.js";
import type { Candle, CorporateActionFactor, MarketView, TradingSession } from "../api";
import type { ChartBar } from "../internal/chart/chart-series";
import { decimalString } from "./support";

// Weekdays from 2024-01-01 on: any calendar does, as long as every session has its own date.
export function weekdayCalendar(count: number): TradingSession[] {
  const sessions: TradingSession[] = [];
  const day = new Date(Date.UTC(2024, 0, 1));
  while (sessions.length < count) {
    if (day.getUTCDay() % 6 !== 0) {
      const date = day.toISOString().slice(0, 10);
      sessions.push({ date, open: `${date}T13:00:00.000Z`, close: `${date}T21:00:00.000Z` });
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return sessions;
}

export function sessionAt(calendar: readonly TradingSession[], index: number): TradingSession {
  const session = calendar.at(index);
  if (!session) throw new Error(`no session at ${String(index)}`);
  return session;
}

export function factorAt(
  calendar: readonly TradingSession[],
  ticker: string,
  exDate: string,
  factor: string,
): CorporateActionFactor {
  const session = calendar.find((s) => s.date === exDate);
  if (!session) throw new Error(`no session on ${exDate}`);
  return { ticker, exDate: session.date, asOf: session.open, factor: decimalString(factor) };
}

export type Bar = { open: number; high: number; low: number; close: number; quantity?: number };

export function candle(ticker: string, session: TradingSession, bar: Bar): Candle {
  return {
    ticker,
    timeframe: "D1",
    session: session.date,
    asOf: session.close,
    open: decimalString(bar.open.toFixed(2)),
    high: decimalString(bar.high.toFixed(2)),
    low: decimalString(bar.low.toFixed(2)),
    close: decimalString(bar.close.toFixed(2)),
    tradedQuantity: bar.quantity ?? 1000,
  };
}

export function chartView(calendar: TradingSession[], candles: Candle[]): MarketView {
  return {
    calendar,
    candles,
    corporateActions: [],
    optionSeries: [],
    optionPrices: [],
    quotes: [],
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

export type WalkOptions = {
  seed: number;
  tickers: number;
  sessions: number;
  // Share of each ticker's variance that every ticker has in common.
  common?: number;
  dailyVolatility?: number;
  drift?: number;
  // Extra drift over the ten sessions after a close above the 20 highs before it: a market where
  // breakouts do carry on, for checking that an edge that exists is found.
  followThrough?: number;
  // Calm and nervous stretches that last for weeks and that all tickers share.
  volatilityRegimes?: boolean;
};

const STEPS_PER_SESSION = 8;

// Prices with nothing to find in them: independent increments with a constant drift, correlated
// across tickers on the same session as a stock exchange's are.
export function randomWalkMarket(options: WalkOptions): { view: MarketView; tickers: string[] } {
  const {
    seed,
    sessions,
    common = 0.35,
    dailyVolatility = 0.02,
    drift = 0,
    followThrough = 0,
    volatilityRegimes = false,
  } = options;
  const normal = normalSource(seed);
  const calendar = weekdayCalendar(sessions);
  const tickers = Array.from(
    { length: options.tickers },
    (_, i) => `TST${String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))}3`,
  );
  const step = dailyVolatility / Math.sqrt(STEPS_PER_SESSION);
  const levels = tickers.map(() => Math.log(20 + 60 * Math.abs(normal())));
  const highs = tickers.map((): number[] => []);
  const pushedUntil = tickers.map(() => -1);
  const candles: Candle[] = [];
  let regime = 0;
  for (const [index, session] of calendar.entries()) {
    if (volatilityRegimes) regime = 0.97 * regime + 0.15 * normal();
    const market = Array.from({ length: STEPS_PER_SESSION }, normal);
    for (const [i, ticker] of tickers.entries()) {
      let level = levels[i] ?? 0;
      const push = index <= (pushedUntil[i] ?? -1) ? followThrough : 0;
      const path = market.map((shared) => {
        const move =
          Math.sqrt(common) * Math.exp(regime) * shared +
          Math.sqrt(1 - common) * Math.exp(regime / 2) * normal();
        level += (drift + push) / STEPS_PER_SESSION + step * move;
        return Math.exp(level);
      });
      levels[i] = level;
      const past = highs[i] ?? [];
      if (index >= 20 && past.slice(-20).every((high) => high < Math.exp(level)))
        pushedUntil[i] = index + 10;
      past.push(Math.max(...path));
      candles.push(
        candle(ticker, session, {
          open: path[0] ?? 0,
          high: Math.max(...path),
          low: Math.min(...path),
          close: path.at(-1) ?? 0,
        }),
      );
    }
  }
  return { view: chartView(calendar, candles), tickers };
}

function normalSource(seed: number): () => number {
  let state = seed >>> 0;
  const uniform = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

// One bar per price, flat at it, for rules that only look at where swings, closes and levels are.
export function flatBars(prices: readonly (number | null)[]): (ChartBar | undefined)[] {
  return prices.map((price) =>
    price === null ? undefined : chartBar({ high: price, low: price, close: price }),
  );
}

export function chartBar(bar: {
  open?: number;
  high: number;
  low: number;
  close: number;
  quantity?: number;
}): ChartBar {
  return {
    open: new Decimal(bar.open ?? bar.close),
    high: new Decimal(bar.high),
    low: new Decimal(bar.low),
    close: new Decimal(bar.close),
    quantity: new Decimal(bar.quantity ?? 1000),
  };
}

// Prices along straight lines between the given [index, price] corners, rounded to the cent.
export function pathThrough(corners: readonly (readonly [number, number])[]): number[] {
  const prices: number[] = [];
  for (const [i, [to, end]] of corners.entries()) {
    const [from, start] = corners[i - 1] ?? [to, end];
    for (let index = prices.length; index <= to; index += 1) {
      const share = to === from ? 1 : (index - from) / (to - from);
      prices.push(Math.round((start + (end - start) * share) * 100) / 100);
    }
  }
  return prices;
}

export function weekdaySessions(
  from: string,
  to: string,
  holidays: readonly string[] = [],
): TradingSession[] {
  const sessions: TradingSession[] = [];
  const day = new Date(`${from}T00:00:00.000Z`);
  for (let date = from; date <= to; date = day.toISOString().slice(0, 10)) {
    if (day.getUTCDay() % 6 !== 0 && !holidays.includes(date)) {
      sessions.push({ date, open: `${date}T13:00:00.000Z`, close: `${date}T21:00:00.000Z` });
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return sessions;
}

// AZEV3 as B3 published it around its 20-for-1 reverse split of 2026-06-26: the nine sessions
// before the ex-date and the ex-date itself. Its range, 2.80 over 2.36, is wider than any of the
// 20 before it.
const azevBars: Readonly<Record<string, Bar>> = {
  "2026-06-15": { open: 0.15, high: 0.16, low: 0.15, close: 0.16 },
  "2026-06-16": { open: 0.16, high: 0.16, low: 0.14, close: 0.15 },
  "2026-06-17": { open: 0.16, high: 0.16, low: 0.14, close: 0.15 },
  "2026-06-18": { open: 0.15, high: 0.16, low: 0.14, close: 0.14 },
  "2026-06-19": { open: 0.15, high: 0.15, low: 0.13, close: 0.14 },
  "2026-06-22": { open: 0.14, high: 0.15, low: 0.14, close: 0.15 },
  "2026-06-23": { open: 0.15, high: 0.15, low: 0.13, close: 0.14 },
  "2026-06-24": { open: 0.14, high: 0.14, low: 0.13, close: 0.13 },
  "2026-06-25": { open: 0.14, high: 0.14, low: 0.12, close: 0.14 },
  "2026-06-26": { open: 2.8, high: 2.8, low: 2.36, close: 2.55 },
};

export const AZEV_EX_DATE = "2026-06-26";

export function azevCandles(calendar: readonly TradingSession[]): Candle[] {
  return calendar.map((session) => {
    const published = azevBars[session.date];
    if (published) return candle("AZEV3", session, published);
    return candle(
      "AZEV3",
      session,
      session.date < AZEV_EX_DATE
        ? { open: 0.15, high: 0.16, low: 0.14, close: 0.15 }
        : { open: 2.55, high: 2.65, low: 2.45, close: 2.55 },
    );
  });
}
