import { Decimal } from "decimal.js";
import {
  decimalStringSchema,
  sessionDateSchema,
  tickerSchema,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";

import type { Database } from "@/db/client";

import { toTradingSession } from "./market-view";
import { isB3MonthlyExpiry } from "./monthly-expiry";
import { sessionsInRange } from "./repositories/calendar-repository";
import { newestSucceededSession } from "./repositories/ingestion-run-repository";
import {
  hasLiveOptionSeries,
  optionSeriesTradedAt,
  type TradedSeriesRow,
} from "./repositories/option-repository";

const MAX_EXPIRIES = 6;
const STRIKES_EACH_SIDE = 4;

export interface ClosingChainQuote {
  ticker: Ticker;
  close: DecimalString;
}

export interface ClosingChainRung {
  strike: DecimalString;
  call: ClosingChainQuote | null;
  put: ClosingChainQuote | null;
  nearest: boolean;
}

export interface ClosingChainExpiry {
  expiry: SessionDate;
  sessionsAhead: number;
  rungs: ClosingChainRung[];
}

export interface ClosingChain {
  listed: boolean;
  expiries: ClosingChainExpiry[];
  // The newest registry session, set only when it trails the chain's own: a series listed since
  // then has prices but no known underlying, so it is missing from the chain.
  registryBehindSince: SessionDate | null;
}

function toQuote(row: TradedSeriesRow | undefined): ClosingChainQuote | null {
  return row
    ? { ticker: tickerSchema.parse(row.ticker), close: decimalStringSchema.parse(row.close) }
    : null;
}

// Two series can share a strike and an expiry (B3 lists American and European calls side by
// side): the one that traded most stands for the rung.
function mostTraded(
  rows: readonly TradedSeriesRow[],
  right: "call" | "put",
): TradedSeriesRow | undefined {
  return rows
    .filter((row) => row.right === right)
    .sort((a, b) => b.trades - a.trades || a.ticker.localeCompare(b.ticker))[0];
}

export function rungsAround(
  rows: readonly TradedSeriesRow[],
  spot: DecimalString,
): ClosingChainRung[] {
  const byStrike = new Map<string, TradedSeriesRow[]>();
  for (const row of rows) {
    byStrike.set(row.strike, [...(byStrike.get(row.strike) ?? []), row]);
  }
  const ladder = [...byStrike.entries()]
    .map(([strike, series]) => ({ strike: new Decimal(strike), raw: strike, series }))
    .sort((a, b) => a.strike.comparedTo(b.strike));

  const distances = ladder.map(({ strike }) => strike.minus(spot).abs());
  const nearest = distances.reduce(
    (best, distance, index) => (distance.lt(distances[best] ?? distance) ? index : best),
    0,
  );
  const from = Math.max(0, nearest - STRIKES_EACH_SIDE);
  return ladder.slice(from, nearest + STRIKES_EACH_SIDE + 1).map(({ raw, series }, index) => ({
    strike: decimalStringSchema.parse(raw),
    call: toQuote(mostTraded(series, "call")),
    put: toQuote(mostTraded(series, "put")),
    nearest: from + index === nearest,
  }));
}

export function closingChainExpiries(
  rows: readonly TradedSeriesRow[],
  sessions: readonly { date: string; open: Date; close: Date }[],
  spot: DecimalString,
  now: Date,
): ClosingChainExpiry[] {
  const calendar = sessions.map(toTradingSession);
  const live = new Set(sessions.filter(({ close }) => close > now).map(({ date }) => date));
  return [...new Set(rows.map((row) => row.expiry))]
    .sort()
    .map((expiry) => sessionDateSchema.parse(expiry))
    .filter((expiry) => live.has(expiry) && isB3MonthlyExpiry(expiry, calendar))
    .slice(0, MAX_EXPIRIES)
    .map((expiry) => ({
      expiry,
      sessionsAhead: sessions.findIndex(({ date }) => date === expiry),
      rungs: rungsAround(
        rows.filter((row) => row.expiry === expiry),
        spot,
      ),
    }));
}

// The nearest expiry with at least `minSessions` ahead, or the furthest one when none has.
export function openingExpiry(
  expiries: readonly ClosingChainExpiry[],
  minSessions: number,
): SessionDate | undefined {
  return (expiries.find(({ sessionsAhead }) => sessionsAhead >= minSessions) ?? expiries.at(-1))
    ?.expiry;
}

// The closing chain (UBIQUITOUS_LANGUAGE.md) of `underlying` at `session`, cut to the strikes
// around `close`: only series that traded in that very session, at the strike they traded under.
// The registry strike is not read: it can trail a corporate action COTAHIST already reflects.
export async function loadClosingChain(
  db: Database,
  underlying: Ticker,
  { session, close }: { session: SessionDate; close: DecimalString },
  now: Date = new Date(),
): Promise<ClosingChain> {
  const [rows, registrySession] = await Promise.all([
    optionSeriesTradedAt(db, underlying, session),
    newestSucceededSession(db, "instruments"),
  ]);
  const registryBehindSince =
    registrySession !== undefined && registrySession < session
      ? sessionDateSchema.parse(registrySession)
      : null;

  const lastExpiry = rows
    .map((row) => row.expiry)
    .sort()
    .at(-1);
  if (lastExpiry === undefined) {
    return {
      listed: await hasLiveOptionSeries(db, underlying, session),
      expiries: [],
      registryBehindSince,
    };
  }
  const sessions = await sessionsInRange(
    db,
    new Date(`${session}T00:00:00.000Z`),
    new Date(`${lastExpiry}T23:59:59.999Z`),
  );
  return {
    listed: true,
    expiries: closingChainExpiries(rows, sessions, close, now),
    registryBehindSince,
  };
}
