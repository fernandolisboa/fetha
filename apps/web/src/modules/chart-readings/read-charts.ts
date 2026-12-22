import { instantSchema, tickerSchema, type Ticker } from "@fetha/contracts";
import { engine } from "@fetha/engine";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";
import {
  buildChartOutcomesView,
  buildChartReadingView,
  isMarketIndex,
  mostTradedTickers,
  tradingSessionForDate,
} from "@/modules/market-data";
import { watchedTickersOfAnyUser } from "@/modules/watchlist";

import {
  deleteReadingsBefore,
  hasOutcomes,
  pendingTickers,
  saveOutcomes,
  saveReading,
  seedReadings,
} from "./chart-readings-repository";

// The set size ADR-0094 calibrated the outcomes on.
export const CHART_UNIVERSE_SIZE = 100;
const RETENTION_DAYS = 7;
// The outcomes are one engine call that cannot be interrupted (ADR-0094 measures it).
const OUTCOMES_BUDGET_MS = 60_000;
// However many watchlists, the steps after this one keep their time.
const READINGS_BUDGET_MS = 60_000;

export interface ReadChartsOutcome {
  session: string;
  status: "ok" | "pending" | "failed";
  universe: number;
  readThisRun: number;
  pending: number;
  outcomes: "stored" | "kept" | "pending" | "failed";
  errors: number;
}

export interface ReadChartsInput {
  session: string;
  deadlineAt?: number;
  now?: () => number;
}

function outcome(session: string, fields: Partial<ReadChartsOutcome>): ReadChartsOutcome {
  return {
    session,
    status: "ok",
    universe: 0,
    readThisRun: 0,
    pending: 0,
    outcomes: "pending",
    errors: 0,
    ...fields,
  };
}

function daysBefore(session: string, days: number): string {
  const date = new Date(`${session}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

// The nightly chart step: one reading per watched or heavily traded ticker, watched ones first,
// for its own budget or until the deadline, then the session's outcomes. A later run does whatever is left.
export async function readCharts(db: Database, input: ReadChartsInput): Promise<ReadChartsOutcome> {
  const { session, deadlineAt } = input;
  const now = input.now ?? Date.now;
  const expired = () => deadlineAt !== undefined && now() >= deadlineAt;
  if (expired()) return outcome(session, { status: "pending" });

  let close: Date;
  let universe: Ticker[];
  let pending: string[];
  try {
    const trading = await tradingSessionForDate(db, session);
    if (!trading) return outcome(session, { status: "failed", errors: 1 });
    close = new Date(trading.close);
    const [traded, watchedByAnyone] = await Promise.all([
      mostTradedTickers(db, session, CHART_UNIVERSE_SIZE),
      watchedTickersOfAnyUser(db),
    ]);
    // An index is stored as its close repeated (ADR-0062): it has no high or low to read.
    const watched = watchedByAnyone.filter((ticker) => !isMarketIndex(ticker));
    universe = traded;
    await seedReadings(db, session, close, [...new Set([...watched, ...traded])]);
    await deleteReadingsBefore(db, daysBefore(session, RETENTION_DAYS));
    const followed = new Set<string>(watched);
    const rows = await pendingTickers(db, session);
    pending = [
      ...rows.filter((ticker) => followed.has(ticker)),
      ...rows.filter((ticker) => !followed.has(ticker)),
    ];
  } catch (error) {
    console.error("chart readings setup failed", safeDbErrorMessage(error));
    return outcome(session, { status: "failed", errors: 1 });
  }

  const at = instantSchema.parse(close.toISOString());
  let readThisRun = 0;
  let errors = 0;
  const readUntil = Math.min(deadlineAt ?? Infinity, now() + READINGS_BUDGET_MS);
  for (const row of pending) {
    if (now() >= readUntil) break;
    try {
      const ticker = tickerSchema.parse(row);
      const view = await buildChartReadingView(db, ticker, close);
      const result = await engine.chartReadings({ view, ticker, at });
      if (!result.ok) {
        console.error("chartReadings failed", { ticker, code: result.error.code });
        errors += 1;
        continue;
      }
      await saveReading(db, ticker, session, result.value);
      readThisRun += 1;
    } catch (error) {
      console.error("chart reading failed for a ticker", safeDbErrorMessage(error));
      errors += 1;
    }
  }

  let outcomes: ReadChartsOutcome["outcomes"] = "pending";
  try {
    if (await hasOutcomes(db, session)) {
      outcomes = "kept";
    } else if (
      universe.length > 0 &&
      (deadlineAt === undefined || deadlineAt - now() >= OUTCOMES_BUDGET_MS)
    ) {
      const view = await buildChartOutcomesView(db, universe, close);
      const result = await engine.chartReadingOutcomes({ view, tickers: universe, at });
      if (result.ok) {
        const { coverage } = result.value;
        await saveOutcomes(db, {
          session,
          asOf: close,
          tickers: universe.length,
          fromSession: coverage.map((entry) => entry.from).sort()[0] ?? null,
          toSession:
            coverage
              .map((entry) => entry.to)
              .sort()
              .at(-1) ?? null,
          outcomes: result.value.outcomes,
          engineVersion: result.value.provenance.engineVersion,
        });
        outcomes = "stored";
      } else {
        console.error("chartReadingOutcomes failed", { code: result.error.code });
        outcomes = "failed";
        errors += 1;
      }
    }
  } catch (error) {
    console.error("chart reading outcomes failed", safeDbErrorMessage(error));
    outcomes = "failed";
    errors += 1;
  }

  let left: number;
  try {
    left = (await pendingTickers(db, session)).length;
  } catch {
    left = pending.length - readThisRun;
  }
  return outcome(session, {
    status:
      outcomes === "failed" ? "failed" : left > 0 || outcomes === "pending" ? "pending" : "ok",
    universe: universe.length,
    readThisRun,
    pending: left,
    outcomes,
    errors,
  });
}
