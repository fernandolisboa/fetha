import { sessionDateSchema } from "@fetha/contracts";
import { sql } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "@/db/client";

import type { CotahistStockRow } from "./adapters/cotahist/schema";
import { parseCotahist } from "./adapters/cotahist/parser";
import { fetchCashLinesBySession } from "./adapters/cotahist/yearly";
import { withSourceLock } from "./repositories/advisory-lock";
import { sessionClosesFrom } from "./repositories/calendar-repository";
import {
  countMissingDailyCandles,
  insertMissingDailyCandles,
} from "./repositories/candle-repository";
import { ensureMonthlyPartition } from "./repositories/partitions";
import { stockCandleRows } from "./stock-candle-rows";

// Neon Free stops writes at 1 GB per branch; a candle and its indexes take under 200 bytes.
const MAX_DATABASE_BYTES = 900_000_000;
const BYTES_PER_CANDLE = 200;

export function candleHistoryRequestSchema(today: string) {
  return z
    .object({
      from: sessionDateSchema,
      to: sessionDateSchema,
      dryRun: z.enum(["true", "false"]).transform((value) => value === "true"),
    })
    .refine(({ from, to }) => from <= to, { error: "from is after to", path: ["from"] })
    .refine(({ to }) => to < today, { error: "to must be before today", path: ["to"] });
}

export type CandleHistoryRequest = z.output<ReturnType<typeof candleHistoryRequestSchema>>;

export interface CandleHistorySummary {
  sessions: number;
  rowsRead: number;
  // In a dry run, the rows a real run would insert.
  rowsInserted: number;
  rowsAlreadyStored: number;
  databaseBytesBefore: number;
  databaseBytesAfter: number;
}

export interface CandleHistoryOptions {
  fetchImpl?: typeof fetch;
  log?: (line: string) => void;
  maxDatabaseBytes?: number;
}

interface SessionLines {
  session: string;
  asOf: Date;
  lines: string[];
}

function stockRows({ session, lines }: SessionLines): CotahistStockRow[] {
  return stockCandleRows(parseCotahist(lines.join("\n"), session));
}

async function readYear(
  db: Database,
  year: number,
  { from, to }: CandleHistoryRequest,
  fetchImpl: typeof fetch,
): Promise<SessionLines[]> {
  const yearStart = `${String(year)}-01-01`;
  const yearEnd = `${String(year)}-12-31`;
  const range = { from: from > yearStart ? from : yearStart, to: to < yearEnd ? to : yearEnd };

  const linesBySession = await fetchCashLinesBySession(year, range, fetchImpl);
  const calendar = (await sessionClosesFrom(db, range.from)).filter((row) => row.date <= range.to);
  const listed = new Set(calendar.map((row) => row.date));
  const notInFile = calendar.filter((row) => !linesBySession.has(row.date)).map((row) => row.date);
  const notInCalendar = [...linesBySession.keys()].filter((date) => !listed.has(date)).sort();
  if (notInFile.length > 0 || notInCalendar.length > 0) {
    throw new Error(
      `calendar and COTAHIST ${String(year)} disagree; in the calendar but not in the file: ` +
        `[${notInFile.join(", ")}]; in the file but not in the calendar: ` +
        `[${notInCalendar.join(", ")}]`,
    );
  }

  return calendar.map((row) => ({
    session: row.date,
    asOf: row.close,
    lines: linesBySession.get(row.date) ?? [],
  }));
}

async function databaseBytes(db: Database): Promise<number> {
  const result = await db.execute<{ bytes: string }>(
    sql`select pg_database_size(current_database()) as bytes`,
  );
  return z.coerce.number().int().parse(result.rows[0]?.bytes);
}

// Writes no `ingestion_runs` row, on purpose (docs/adr/0017, addendum on the history load).
export async function loadCandleHistory(
  db: Database,
  request: CandleHistoryRequest,
  options: CandleHistoryOptions = {},
): Promise<CandleHistorySummary> {
  const { fetchImpl = fetch, log = console.log, maxDatabaseBytes = MAX_DATABASE_BYTES } = options;

  const months = new Map<string, SessionLines[]>();
  const firstYear = Number(request.from.slice(0, 4));
  const lastYear = Number(request.to.slice(0, 4));
  for (let year = firstYear; year <= lastYear; year += 1) {
    for (const entry of await readYear(db, year, request, fetchImpl)) {
      const month = entry.session.slice(0, 7);
      months.set(month, [...(months.get(month) ?? []), entry]);
    }
  }

  const databaseBytesBefore = await databaseBytes(db);
  const counts = new Map<string, { candles: number; missing: number }>();
  for (const [month, entries] of months) {
    const total = { candles: 0, missing: 0 };
    for (const entry of entries) {
      const counted = await countMissingDailyCandles(db, entry.session, stockRows(entry));
      total.candles += counted.candles;
      total.missing += counted.missing;
    }
    counts.set(month, total);
  }

  const missing = [...counts.values()].reduce((sum, month) => sum + month.missing, 0);
  const projectedBytes = databaseBytesBefore + missing * BYTES_PER_CANDLE;
  if (projectedBytes > maxDatabaseBytes) {
    throw new Error(
      `refusing to load: ${String(databaseBytesBefore)} bytes stored plus ${String(missing)} ` +
        `new rows would reach ${String(projectedBytes)} bytes, over ${String(maxDatabaseBytes)}`,
    );
  }

  let sessions = 0;
  let rowsRead = 0;
  let rowsInserted = 0;
  for (const [month, entries] of months) {
    const counted = counts.get(month) ?? { candles: 0, missing: 0 };
    let inserted = counted.missing;
    if (!request.dryRun) {
      await ensureMonthlyPartition(db, "candles", `${month}-01`);
      inserted = 0;
      for (const entry of entries) {
        const rows = stockRows(entry);
        inserted += await withSourceLock(db, "cotahist", (tx) =>
          insertMissingDailyCandles(tx, entry.asOf, rows),
        );
      }
    }
    sessions += entries.length;
    rowsRead += counted.candles;
    rowsInserted += inserted;
    log(
      `${month}: ${String(entries.length)} sessions, ${String(counted.candles)} rows read, ` +
        `${String(inserted)} ${request.dryRun ? "would be inserted" : "inserted"}, ` +
        `${String(counted.candles - inserted)} already stored`,
    );
  }

  return {
    sessions,
    rowsRead,
    rowsInserted,
    rowsAlreadyStored: rowsRead - rowsInserted,
    databaseBytesBefore,
    databaseBytesAfter: await databaseBytes(db),
  };
}
