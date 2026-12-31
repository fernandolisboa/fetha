import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  like,
  lte,
  max,
  min,
  notExists,
  notInArray,
  or,
} from "drizzle-orm";
import { sql } from "drizzle-orm";
import Decimal from "decimal.js";
import {
  decimalStringSchema,
  sessionDateSchema,
  tickerPrefixQuerySchema,
  tickerSchema,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";

import type { Database } from "@/db/client";
import { candles, tradingSessions, listedShares } from "../schema";

import type { CotahistStockRow } from "../adapters/cotahist/schema";
import type { IndexClosePoint } from "../adapters/b3-indexes/schema";
import { marketIndexTickersForQuery } from "../market-index";
import { ensureMonthlyPartition } from "./partitions";

// The storage-side timeframe literal `candles` rows are keyed by; distinct
// from the engine's own `"D1"` domain concept a `MarketView.candles[]` row
// carries (ADR-0013), which every reader maps to regardless of this value.
export const DAILY_TIMEFRAME = "1d";
const CHUNK_SIZE = 1000;
// Marks a row as a published index level: every row COTAHIST writes traded something (ADR-0062).
const INDEX_LEVEL_TRADED_QUANTITY = 0;

export interface CandleRow {
  ticker: Ticker;
  session: SessionDate;
  asOf: Date;
  open: DecimalString;
  high: DecimalString;
  low: DecimalString;
  close: DecimalString;
  tradedQuantity: number;
}

export interface InstrumentSearchResult {
  ticker: Ticker;
  session: SessionDate;
  close: DecimalString;
}

interface RawCandleRow {
  ticker: string;
  session: string;
  asOf: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  tradedQuantity: number;
}

// The repository is the one edge storage-shaped rows cross (CLAUDE.md
// "validation at the edges"): every caller downstream gets `Ticker`,
// `SessionDate` and `DecimalString`, never a raw `string` to re-parse.
function toCandleRow(row: RawCandleRow): CandleRow {
  return {
    ticker: tickerSchema.parse(row.ticker),
    session: sessionDateSchema.parse(row.session),
    asOf: row.asOf,
    open: decimalStringSchema.parse(row.open),
    high: decimalStringSchema.parse(row.high),
    low: decimalStringSchema.parse(row.low),
    close: decimalStringSchema.parse(row.close),
    tradedQuantity: row.tradedQuantity,
  };
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function dedupeByTicker(rows: CotahistStockRow[]): CotahistStockRow[] {
  const byTicker = new Map<string, CotahistStockRow>();
  for (const row of rows) {
    byTicker.set(`${row.ticker}:${row.session}`, row);
  }
  return [...byTicker.values()];
}

function toDailyCandleValues(asOf: Date, rows: CotahistStockRow[]) {
  return rows.map((row) => ({
    ticker: row.ticker,
    timeframe: DAILY_TIMEFRAME,
    session: row.session,
    asOf,
    open: row.open,
    high: row.high,
    low: row.low,
    close: row.close,
    tradedQuantity: row.tradedQuantity,
  }));
}

export async function upsertDailyCandles(
  db: Database,
  session: string,
  asOf: Date,
  rows: CotahistStockRow[],
): Promise<number> {
  const deduped = dedupeByTicker(rows);
  if (deduped.length === 0) {
    return 0;
  }
  await ensureMonthlyPartition(db, "candles", session);

  for (const batch of chunk(deduped, CHUNK_SIZE)) {
    await db
      .insert(candles)
      .values(toDailyCandleValues(asOf, batch))
      .onConflictDoUpdate({
        target: [candles.ticker, candles.timeframe, candles.session],
        set: {
          asOf,
          open: sql`excluded.open`,
          high: sql`excluded.high`,
          low: sql`excluded.low`,
          close: sql`excluded.close`,
          tradedQuantity: sql`excluded.traded_quantity`,
        },
      });
  }

  return deduped.length;
}

// The history load never changes a stored candle, unlike the nightly upsert above. It calls this
// inside the `cotahist` lock's transaction, and ensures the month's partition before it: partition
// DDL stays outside that transaction.
export async function insertMissingDailyCandles(
  db: Database,
  asOf: Date,
  rows: CotahistStockRow[],
): Promise<number> {
  let inserted = 0;
  for (const batch of chunk(dedupeByTicker(rows), CHUNK_SIZE)) {
    const result = await db
      .insert(candles)
      .values(toDailyCandleValues(asOf, batch))
      .onConflictDoNothing({ target: [candles.ticker, candles.timeframe, candles.session] });
    inserted += result.rowCount ?? 0;
  }
  return inserted;
}

export async function countMissingDailyCandles(
  db: Database,
  session: string,
  rows: CotahistStockRow[],
): Promise<{ candles: number; missing: number }> {
  const tickers = dedupeByTicker(rows).map((row) => row.ticker);
  if (tickers.length === 0) {
    return { candles: 0, missing: 0 };
  }
  const [row] = await db
    .select({ stored: count() })
    .from(candles)
    .where(
      and(
        inArray(candles.ticker, tickers),
        eq(candles.timeframe, DAILY_TIMEFRAME),
        eq(candles.session, session),
      ),
    );
  return { candles: tickers.length, missing: tickers.length - (row?.stored ?? 0) };
}

// A market index's level, O=H=L=C and zero traded quantity (ADR-0062): the four
// equal prices are a close repeated, not fabricated highs and lows, and no evaluation that
// reads `high`, `low` or `tradedQuantity` ever sees this row (indexes never enter an evaluated
// universe). One batch of `upsertIndexCandles` can span more than one calendar month (the first
// backfill brings in 2024..today in one call), so every distinct month is partitioned first.
export async function upsertIndexCandles(
  db: Database,
  rows: IndexClosePoint[],
  ticker: Ticker,
  asOfBySession: Map<string, Date>,
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }

  const months = new Set(rows.map((row) => row.date.slice(0, 7)));
  for (const month of months) {
    await ensureMonthlyPartition(db, "candles", `${month}-01`);
  }

  for (const batch of chunk(rows, CHUNK_SIZE)) {
    await db
      .insert(candles)
      .values(
        batch.map((row) => {
          const asOf = asOfBySession.get(row.date);
          if (!asOf) {
            throw new Error(`no asOf instant resolved for index session ${row.date}`);
          }
          return {
            ticker,
            timeframe: DAILY_TIMEFRAME,
            session: row.date,
            asOf,
            open: row.close,
            high: row.close,
            low: row.close,
            close: row.close,
            tradedQuantity: INDEX_LEVEL_TRADED_QUANTITY,
          };
        }),
      )
      .onConflictDoUpdate({
        target: [candles.ticker, candles.timeframe, candles.session],
        set: {
          asOf: sql`excluded.as_of`,
          open: sql`excluded.open`,
          high: sql`excluded.high`,
          low: sql`excluded.low`,
          close: sql`excluded.close`,
          tradedQuantity: sql`excluded.traded_quantity`,
        },
      });
  }

  return rows.length;
}

// A row COTAHIST once wrote for the index (ADR-0062) counts as missing here.
export async function firstSessionWithoutIndexCandle(
  db: Database,
  ticker: Ticker,
  toSession: string,
): Promise<string | null> {
  const [row] = await db
    .select({ first: min(tradingSessions.date) })
    .from(tradingSessions)
    .where(
      and(
        lte(tradingSessions.date, toSession),
        notExists(
          db
            .select({ session: candles.session })
            .from(candles)
            .where(
              and(
                eq(candles.ticker, ticker),
                eq(candles.timeframe, DAILY_TIMEFRAME),
                eq(candles.session, tradingSessions.date),
                eq(candles.tradedQuantity, INDEX_LEVEL_TRADED_QUANTITY),
              ),
            ),
        ),
      ),
    );
  return row?.first ?? null;
}

function isStoredLevel(row: CandleRow, close: string): boolean {
  return (
    row.tradedQuantity === INDEX_LEVEL_TRADED_QUANTITY &&
    [row.open, row.high, row.low, row.close].every((price) => new Decimal(price).equals(close))
  );
}

export async function reconcileIndexCandles(
  db: Database,
  points: IndexClosePoint[],
  ticker: Ticker,
  asOfBySession: Map<string, Date>,
): Promise<{ written: string[]; corrected: string[] }> {
  const dates = points.map((point) => point.date).sort();
  const [first] = dates;
  const last = dates.at(-1);
  if (first === undefined || last === undefined) {
    return { written: [], corrected: [] };
  }
  const stored = new Map<string, CandleRow>(
    (await candlesInSessionRange(db, [ticker], first, last)).map((row) => [row.session, row]),
  );
  const changed = points.filter((point) => {
    const row = stored.get(point.date);
    return row === undefined || !isStoredLevel(row, point.close);
  });
  await upsertIndexCandles(db, changed, ticker, asOfBySession);
  const written = changed.map((point) => point.date);
  return { written, corrected: written.filter((date) => stored.has(date)) };
}

// Every daily candle for `tickers` whose session falls in [fromSession,
// toSession], oldest first: the shape a `DataWindow`-driven MarketView
// needs (#19), driven by session dates rather than a row-count limit so a
// strategy's own indicator warm-up decides how far back to load, not a
// fixed constant.
export async function candlesInSessionRange(
  db: Database,
  tickers: string[],
  fromSession: string,
  toSession: string,
): Promise<CandleRow[]> {
  if (tickers.length === 0) {
    return [];
  }
  const rows = await db
    .select({
      ticker: candles.ticker,
      session: candles.session,
      asOf: candles.asOf,
      open: candles.open,
      high: candles.high,
      low: candles.low,
      close: candles.close,
      tradedQuantity: candles.tradedQuantity,
    })
    .from(candles)
    .where(
      and(
        inArray(candles.ticker, tickers),
        eq(candles.timeframe, DAILY_TIMEFRAME),
        gte(candles.session, fromSession),
        lte(candles.session, toSession),
      ),
    )
    .orderBy(asc(candles.ticker), asc(candles.session));
  return rows.map(toCandleRow);
}

// Every daily candle for `tickers` visible at or before `at`, latest session first, capped at
// `limit`: `buildOperationMarketView`'s own trailing window, shared by the single-ticker
// underlying query and the multi-ticker `extraInstruments` one, which only ever differed in
// `tickers` and `limit`.
export async function candlesAtOrBefore(
  db: Database,
  tickers: readonly string[],
  at: Date,
  limit: number,
): Promise<CandleRow[]> {
  if (tickers.length === 0) {
    return [];
  }
  const rows = await db
    .select({
      ticker: candles.ticker,
      session: candles.session,
      asOf: candles.asOf,
      open: candles.open,
      high: candles.high,
      low: candles.low,
      close: candles.close,
      tradedQuantity: candles.tradedQuantity,
    })
    .from(candles)
    .where(
      and(
        inArray(candles.ticker, [...tickers]),
        eq(candles.timeframe, DAILY_TIMEFRAME),
        lte(candles.asOf, at),
      ),
    )
    .orderBy(desc(candles.session))
    .limit(limit);
  return rows.map(toCandleRow);
}

export async function tickersByFinancialVolume(
  db: Database,
  input: { fromSession: string; toSession: string; excluding: readonly string[]; limit: number },
): Promise<Ticker[]> {
  const volume = sql`sum(${candles.close} * ${candles.tradedQuantity})`;
  const rows = await db
    .select({ ticker: candles.ticker })
    .from(candles)
    .where(
      and(
        eq(candles.timeframe, DAILY_TIMEFRAME),
        gte(candles.session, input.fromSession),
        lte(candles.session, input.toSession),
        notInArray(candles.ticker, [...input.excluding]),
      ),
    )
    .groupBy(candles.ticker)
    .orderBy(desc(volume), asc(candles.ticker))
    .limit(input.limit);
  return rows.map((row) => tickerSchema.parse(row.ticker));
}

// One per company (the first four characters of a ticker): its most traded share or unit, the
// companies ordered by that ticker's volume (docs/adr/0103).
export async function stocksByFinancialVolume(
  db: Database,
  input: { fromSession: string; toSession: string; limit: number },
): Promise<Ticker[]> {
  const volume = sql`sum(${candles.close} * ${candles.tradedQuantity})`;
  const company = sql`left(${candles.ticker}, 4)`;
  const byCompany = db
    .selectDistinctOn([company], { ticker: candles.ticker, volume: volume.as("volume") })
    .from(candles)
    .innerJoin(listedShares, eq(listedShares.ticker, candles.ticker))
    .where(
      and(
        eq(candles.timeframe, DAILY_TIMEFRAME),
        gte(candles.session, input.fromSession),
        lte(candles.session, input.toSession),
      ),
    )
    .groupBy(candles.ticker)
    .orderBy(company, desc(volume), asc(candles.ticker))
    .as("by_company");
  const rows = await db
    .select({ ticker: byCompany.ticker })
    .from(byCompany)
    .orderBy(desc(byCompany.volume), asc(byCompany.ticker))
    .limit(input.limit);
  return rows.map((row) => tickerSchema.parse(row.ticker));
}

export async function latestCandle(db: Database, ticker: string): Promise<CandleRow | null> {
  const [row] = await db
    .select({
      ticker: candles.ticker,
      session: candles.session,
      asOf: candles.asOf,
      open: candles.open,
      high: candles.high,
      low: candles.low,
      close: candles.close,
      tradedQuantity: candles.tradedQuantity,
    })
    .from(candles)
    .where(and(eq(candles.ticker, ticker), eq(candles.timeframe, DAILY_TIMEFRAME)))
    .orderBy(desc(candles.session))
    .limit(1);
  return row ? toCandleRow(row) : null;
}

// The last `limit` daily closes of each of `tickers`, oldest first, in one round trip: a lateral
// probe per ticker rides the `(ticker, timeframe, session)` primary key, so a watchlist of a
// hundred tickers reads a hundred short index ranges, not their whole history. A ticker with no
// candle has no entry in the map.
export async function recentDailyCloses(
  db: Database,
  tickers: readonly string[],
  limit: number,
): Promise<Map<string, DecimalString[]>> {
  const closesByTicker = new Map<string, DecimalString[]>();
  if (tickers.length === 0) {
    return closesByTicker;
  }
  const wanted = sql.join(
    tickers.map((ticker) => sql`${ticker}`),
    sql`, `,
  );
  const result = await db.execute<{ ticker: string; close: string }>(sql`
    select wanted.ticker, recent.close::text as close
    from unnest(array[${wanted}]::text[]) as wanted(ticker)
    cross join lateral (
      select ${candles.session} as session, ${candles.close} as close
      from ${candles}
      where ${candles.ticker} = wanted.ticker and ${candles.timeframe} = ${DAILY_TIMEFRAME}
      order by ${candles.session} desc
      limit ${limit}
    ) as recent
    order by wanted.ticker, recent.session asc
  `);
  for (const row of result.rows) {
    const closes = closesByTicker.get(row.ticker) ?? [];
    closes.push(decimalStringSchema.parse(row.close));
    closesByTicker.set(row.ticker, closes);
  }
  return closesByTicker;
}

export interface FirstClose {
  ticker: Ticker;
  from: SessionDate;
  session: SessionDate;
  asOf: Date;
  close: DecimalString;
}

export async function firstClosesFrom(
  db: Database,
  wanted: readonly { ticker: Ticker; from: SessionDate }[],
): Promise<FirstClose[]> {
  if (wanted.length === 0) {
    return [];
  }
  const tickers = sql.join(
    wanted.map(({ ticker }) => sql`${ticker}`),
    sql`, `,
  );
  const froms = sql.join(
    wanted.map(({ from }) => sql`${from}`),
    sql`, `,
  );
  const result = await db.execute<{
    ticker: string;
    from_session: string;
    session: string;
    as_of: string | Date;
    close: string;
  }>(sql`
    select wanted.ticker, wanted.from_session::text as from_session,
      first.session::text as session, first.as_of, first.close::text as close
    from unnest(array[${tickers}]::text[], array[${froms}]::date[]) as wanted(ticker, from_session)
    cross join lateral (
      select ${candles.session} as session, ${candles.asOf} as as_of, ${candles.close} as close
      from ${candles}
      where ${candles.ticker} = wanted.ticker and ${candles.timeframe} = ${DAILY_TIMEFRAME}
        and ${candles.session} >= wanted.from_session
      order by ${candles.session} asc
      limit 1
    ) as first
  `);
  return result.rows.map((row) => ({
    ticker: tickerSchema.parse(row.ticker),
    from: sessionDateSchema.parse(row.from_session),
    session: sessionDateSchema.parse(row.session),
    asOf: new Date(row.as_of),
    close: decimalStringSchema.parse(row.close),
  }));
}

// Reference data only (ADR-0017): no per-user scope. `tickerPrefixQuerySchema`
// keeps live `LIKE` wildcards out of the pattern built below. `DISTINCT ON` collapses "match + latest close per ticker" into the one
// query a search-as-you-type call (the instrument combobox, #13) needs,
// instead of a follow-up round trip per match. Tickers are stored uppercase
// (`tickerSchema`, @fetha/contracts), so the query is uppercased here and
// matched with a plain `LIKE` prefix, which the `candles (ticker
// text_pattern_ops)` index (#74) can actually use; `ILIKE` cannot.

export async function searchInstruments(
  db: Database,
  query: string,
  limit: number,
): Promise<InstrumentSearchResult[]> {
  const trimmed = query.trim();
  if (!tickerPrefixQuerySchema.safeParse(trimmed).success) {
    return [];
  }
  const pattern = `${trimmed.toUpperCase()}%`;
  // "ibovespa" is not itself a prefix of `IBOV11`, so the alias match is added to the `LIKE`
  // prefix match rather than replacing it (ADR-0062): "ibov" already hits
  // `IBOV11` by prefix alone and must not also hit it through the alias clause, which
  // `marketIndexTickersForQuery` never duplicates since it returns each index ticker at most
  // once. `inArray([])` would still work, but the clause is only added once it has a ticker
  // to add, so the `text_pattern_ops` index keeps serving the plain `LIKE` on its own.
  const aliasTickers = marketIndexTickersForQuery(trimmed);
  const matcher =
    aliasTickers.length > 0
      ? or(like(candles.ticker, pattern), inArray(candles.ticker, aliasTickers))
      : like(candles.ticker, pattern);
  const rows = await db
    .selectDistinctOn([candles.ticker], {
      ticker: candles.ticker,
      session: candles.session,
      close: candles.close,
    })
    .from(candles)
    .where(and(eq(candles.timeframe, DAILY_TIMEFRAME), matcher))
    .orderBy(asc(candles.ticker), desc(candles.session))
    .limit(limit);

  return rows.map((row) => ({
    ticker: tickerSchema.parse(row.ticker),
    session: sessionDateSchema.parse(row.session),
    close: decimalStringSchema.parse(row.close),
  }));
}

// The first and last ingested candle session, across the whole universe,
// inside `period` — never a whole-period load: the creation-time refusal
// for a `from` the calendar carries but that has no ingested candle for
// any ticker in the universe used to answer this with
// `loadMarketView(...).candles.length === 0`, the same whole-period
// MarketView materialisation `run-chunk.ts` needs a 300-second route budget
// for — paid in a Server Action with no raised duration at all. Also the
// data-clamp for the run's own `period` (#18): the ANBIMA calendar is
// ingested from `FIRST_INGESTED_CALENDAR_YEAR` while COTAHIST candle
// history starts whenever this app first ingested a session, and
// back-fills only `RECENT_SESSION_WINDOW` sessions on top of that — both
// far narrower than the calendar's own reach on *either* end. Clamping
// only `to` left `from` exactly as exposed: a `from` before candle history begins
// still passes the calendar check and buys hundreds of candle-less equity
// points with no note, diluting CAGR, Sharpe and exposure on an immutable
// run. One `MIN()`/`MAX()` aggregate query against the `(ticker, timeframe,
// session)` index gives existence and both clamps together. Deliberately the
// union across `universe`, not an intersection per ticker: bounding to the
// range every ticker already has data for would silently shrink a run's
// period whenever one watchlist ticker listed later than the rest, with no
// way for the user to tell a short history from a short request. Any
// resulting interior gap — a ticker with no candle on a session inside this
// union range — is the engine's problem now, not this clamp's: ADR-0041
// excludes a candle-less session from `metrics.sessions` (and notes the
// count) rather than letting it dilute the run.
export async function candleSessionBoundsInRange(
  db: Database,
  universe: string[],
  period: { from: string; to: string },
): Promise<{ first: string; last: string } | undefined> {
  if (universe.length === 0) {
    return undefined;
  }
  const [row] = await db
    .select({ first: min(candles.session), last: max(candles.session) })
    .from(candles)
    .where(
      and(
        inArray(candles.ticker, universe),
        eq(candles.timeframe, DAILY_TIMEFRAME),
        gte(candles.session, period.from),
        lte(candles.session, period.to),
      ),
    );
  if (!row?.first || !row.last) {
    return undefined;
  }
  return { first: row.first, last: row.last };
}

// Oldest first, bounded to the last `limit` sessions: the shape a candle
// chart and the engine's `indicators()` both want (CONTEXT.md's "data views
// by instrument, timeframe and date range").
export async function recentDailyCandles(
  db: Database,
  ticker: string,
  limit: number,
): Promise<CandleRow[]> {
  const rows = await db
    .select({
      ticker: candles.ticker,
      session: candles.session,
      asOf: candles.asOf,
      open: candles.open,
      high: candles.high,
      low: candles.low,
      close: candles.close,
      tradedQuantity: candles.tradedQuantity,
    })
    .from(candles)
    .where(and(eq(candles.ticker, ticker), eq(candles.timeframe, DAILY_TIMEFRAME)))
    .orderBy(desc(candles.session))
    .limit(limit);
  return rows.reverse().map(toCandleRow);
}

export interface DailyPricesAroundDate {
  ticker: string;
  date: string;
  closeBefore: string | null;
  openOnOrAfter: string | null;
}

export async function dailyPricesAround(
  db: Database,
  tickerDates: readonly { ticker: string; date: string }[],
): Promise<DailyPricesAroundDate[]> {
  if (tickerDates.length === 0) {
    return [];
  }
  const listed = sql.join(
    tickerDates.map(({ ticker, date }) => sql`(${ticker}::text, ${date}::date)`),
    sql`, `,
  );
  const result = await db.execute<{
    ticker: string;
    date: string;
    close_before: string | null;
    open_on_or_after: string | null;
  }>(sql`
    with listed (ticker, date) as (values ${listed})
    select listed.ticker, listed.date::text as date,
      earlier.close as close_before, later.open as open_on_or_after
    from listed
    left join lateral (
      select ${candles.close} as close from ${candles}
      where ${candles.ticker} = listed.ticker and ${candles.timeframe} = ${DAILY_TIMEFRAME}
        and ${candles.session} < listed.date
      order by ${candles.session} desc limit 1
    ) earlier on true
    left join lateral (
      select ${candles.open} as open from ${candles}
      where ${candles.ticker} = listed.ticker and ${candles.timeframe} = ${DAILY_TIMEFRAME}
        and ${candles.session} >= listed.date
      order by ${candles.session} asc limit 1
    ) later on true
  `);
  return result.rows.map((row) => ({
    ticker: row.ticker,
    date: row.date,
    closeBefore: row.close_before,
    openOnOrAfter: row.open_on_or_after,
  }));
}
