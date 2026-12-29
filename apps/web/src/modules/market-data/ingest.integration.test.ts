import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { zipSync } from "fflate";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import {
  candles,
  cashDistributionIssuers,
  exchangeRateContext,
  exchangeRates,
  companyFilings,
  companySectors,
  companyTickers,
  cvmStatementFiles,
  ingestionRuns,
  listedShares,
  macroPoints,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "./schema";

import {
  calendarMarkerSession,
  continueIvIndexBackfill,
  ingest,
  runSessionBoundSource,
  runSource,
  type IngestOutcome,
} from "./ingest";
import { gaps } from "./freshness";
import { tradingSessionsForYear } from "./adapters/anbima-calendar/source";
import { computeIvIndexForSession } from "./iv-index-compute";
import { maxOptionSeriesExpiry } from "./repositories/option-repository";
import { upsertTradingSessions } from "./repositories/calendar-repository";
import { withSourceLock } from "./repositories/advisory-lock";
import { ensureMonthlyPartition } from "./repositories/partitions";
import { succeededSessionsMissingRun } from "./repositories/ingestion-run-repository";
import { ivIndexPointsInRange } from "./repositories/iv-index-repository";
import { impliedVolatilityIndexPoints } from "./schema";

// Wraps the real implementation, so every test computes the IV index for
// real except the one that forces it to throw (#264).
vi.mock("./iv-index-compute", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./iv-index-compute")>();
  return { ...actual, computeIvIndexForSession: vi.fn(actual.computeIvIndexForSession) };
});
const computeIvIndexForSessionMock = vi.mocked(computeIvIndexForSession);
vi.mock("./repositories/option-repository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./repositories/option-repository")>();
  return { ...actual, maxOptionSeriesExpiry: vi.fn(actual.maxOptionSeriesExpiry) };
});
const maxOptionSeriesExpiryMock = vi.mocked(maxOptionSeriesExpiry);

const TEST_SESSION = "2026-06-15";
const STOCK_TICKER = "ZZT3";
const LOT_QUOTED_TICKER = "ZZTL11";
const OPTION_TICKER = "ZZTW999";
const OPTION_ISIN = "BRZZZTOPTW01";

function padRight(value: string, length: number): string {
  return value.slice(0, length).padEnd(length, " ");
}
function padLeft(value: string, length: number): string {
  return value.slice(0, length).padStart(length, "0");
}

// B3's own 2026-12-21 line for the index, re-dated to the requested session (#462).
function ibov11CotahistLine(session: string): string {
  const line =
    "012026122102IBOV11      010IBOVESPA    IBO/         R$  000001670600000000167060000000016706000000001670600000000167060000000000000000000000000000000002000000000000030689000000005126904340000000000000009999123100001000000000000000BRIBOVINDM18023";
  return line.replace("20261221", session.replaceAll("-", ""));
}

function buildCotahistFixture(session: string, withIndexLine = false): Uint8Array {
  function baseRow(tpmerc: string, ticker: string, factor = "1"): string {
    let row = "01";
    row += session.replaceAll("-", "");
    row += "02";
    row += padRight(ticker, 12);
    row += tpmerc;
    row += padRight("TESTE", 12);
    row += padRight("ON", 10);
    row += padRight("", 3);
    row += padRight("R$", 4);
    row += padLeft("100", 13);
    row += padLeft("110", 13);
    row += padLeft("90", 13);
    row += padLeft("105", 13);
    row += padLeft("108", 13);
    row += padLeft("107", 13);
    row += padLeft("109", 13);
    row += padLeft("50", 5);
    row += padLeft("1000", 18);
    row += padLeft("108000", 18);
    if (tpmerc === "070") {
      row += padLeft("500", 13);
      row += "0";
      row += "20261016";
      row += padLeft("1", 7);
    } else {
      row += padLeft("0", 13);
      row += "0";
      row += padRight("", 8);
      row += padLeft(factor, 7);
    }
    row += padLeft("0", 13);
    row += padRight("BRZZZTESTE01", 12);
    row += padLeft("99", 3);
    return row;
  }

  const header = padRight(
    `00COTAHIST.2026${padRight("BOVESPA", 7)}${session.replaceAll("-", "")}`,
    245,
  );
  const stock = baseRow("010", STOCK_TICKER);
  const option = baseRow("070", OPTION_TICKER);
  const trailer = padRight("9900003", 245);
  const indexLines = withIndexLine
    ? [ibov11CotahistLine(session), baseRow("010", LOT_QUOTED_TICKER, "1000")]
    : [];
  const content = [header, stock, ...indexLines, option, trailer].join("\r\n");
  return zipSync({
    [`COTAHIST_D${session.split("-").reverse().join("")}.TXT`]: new TextEncoder().encode(content),
  });
}

function registryTable(
  columns: string,
  ...rows: ReadonlyArray<ReadonlyArray<string | number | null>>
): string {
  return JSON.stringify({ columns: columns.split(" ").map((name) => ({ name })), values: rows });
}

function buildInstrumentsFixture(session: string): string {
  return registryTable(
    "RptDt TckrSymb Asst ISIN XprtnDt OptnStyle ExrcPric OptnTp SctyCtgyNm PricFctr",
    [
      `${session}T00:00:00`,
      OPTION_TICKER,
      "ZZT3",
      OPTION_ISIN,
      "2026-10-16T00:00:00",
      "AMER",
      5,
      "Call",
      "OPTION ON EQUITIES",
      1,
    ],
  );
}

const LISTED_TICKER = "ZZZT3";
const CASH_COLUMNS =
  "RptDt TckrSymb Asst SgmtNm MktNm SctyCtgyNm ISIN XprtnDt OptnStyle ExrcPric OptnTp SpcfctnCd MktCptlstn PricFctr";

function buildCashInstrumentsFixture(session: string, shares: number): string {
  const rptDt = `${session}T00:00:00`;
  return registryTable(
    CASH_COLUMNS,
    [
      rptDt,
      LISTED_TICKER,
      "ZZZT",
      "CASH",
      "EQUITY-CASH",
      "SHARES",
      "BRZZZTESTE01",
      null,
      null,
      null,
      null,
      "ON      NM",
      shares,
      null,
    ],
    [
      rptDt,
      OPTION_TICKER,
      "ZZT3",
      "EQUITY CALL",
      "EQUITY-DERIVATE",
      "OPTION ON EQUITIES",
      OPTION_ISIN,
      "2026-10-16T00:00:00",
      "AMER",
      5,
      "Call",
      null,
      null,
      1,
    ],
  );
}

function registrySessionOf(init: RequestInit | undefined): string {
  return (JSON.parse(init?.body as string) as { Date: string }).Date;
}

// Answers the registry of each session with `registry(session)`, or 400 when
// it returns null, like B3 for the dates it serves no file for.
function fetchWithRegistries(registry: (session: string) => string | null): typeof fetch {
  const base = fakeFetch(TEST_SESSION);
  return ((input: string, init?: RequestInit) => {
    if (input.includes("bdi/table/export")) {
      const content = registry(registrySessionOf(init));
      return Promise.resolve(
        content === null
          ? new Response("bad request", { status: 400 })
          : new Response(content, { status: 200 }),
      );
    }
    return base(input as unknown as RequestInfo, init);
  }) as unknown as typeof fetch;
}

async function recordSucceededInstrumentsRun(session: string): Promise<void> {
  await getDb()
    .insert(ingestionRuns)
    .values({
      source: "instruments",
      session,
      status: "succeeded",
      startedAt: new Date(`${session}T22:00:00.000Z`),
      finishedAt: new Date(`${session}T22:01:00.000Z`),
      rowCount: 1,
    });
}

function buildSgsFixture(url: string): string {
  const params = new URL(url).searchParams;
  const finalDate = params.get("dataFinal");
  if (finalDate !== "15/06/2026") {
    return JSON.stringify([]);
  }
  // Also carries the prior trading session's own value (12/06/2026, a
  // Friday, the session immediately before TEST_SESSION on the real
  // calendar): the IV index needs a CDI point visible at TEST_SESSION's own
  // close, which — because CDI's `asOf` is the next session's open — can
  // only be a point dated on or before the previous trading session,
  // never TEST_SESSION's own same-day value.
  return JSON.stringify([
    { data: "12/06/2026", valor: "0.05" },
    { data: "15/06/2026", valor: "0.05" },
  ]);
}

// Days 1..28 of every month, so the fixture never lands on an invalid calendar date regardless
// of year: enough for every test session this file exercises (none past day 28) to come back
// "published" by default, without pinning the fixture to one specific year or day.
function buildIndexYearFixture(close = "100.000,00"): string {
  const results = Array.from({ length: 28 }, (_, index) => {
    const row: Record<string, unknown> = { day: index + 1 };
    for (let month = 1; month <= 12; month += 1) {
      row[`rateValue${String(month)}`] = close;
    }
    return row;
  });
  return JSON.stringify({ min: null, max: null, results });
}

// Like `fakeFetch`, but B3 publishes every calendar day of the requested year, so no session is
// left without a level.
function fetchWithEveryIndexDay(session: string, onIndexRequest = () => {}): typeof fetch {
  const base = fakeFetch(session);
  return ((input: string, init?: RequestInit) => {
    if (!input.includes("indexStatisticsProxy")) {
      return base(input, init);
    }
    onIndexRequest();
    const pad = (value: number) => String(value).padStart(2, "0");
    const { year } = JSON.parse(
      Buffer.from(input.split("/").at(-1) ?? "", "base64").toString("utf8"),
    ) as { year: string };
    const results = Array.from({ length: 31 }, (_, index) => {
      const day = index + 1;
      const row: Record<string, unknown> = { day };
      for (let month = 1; month <= 12; month += 1) {
        const exists = day <= new Date(Date.UTC(Number(year), month, 0)).getUTCDate();
        row[`rateValue${String(month)}`] = exists ? `1${pad(month)}.0${pad(day)},00` : null;
      }
      return row;
    });
    return Promise.resolve(new Response(JSON.stringify({ min: null, max: null, results })));
  }) as unknown as typeof fetch;
}

const CVM_FIXTURES = path.join(import.meta.dirname, "adapters", "cvm", "fixtures");
const CVM_FIXTURE_CNPJS = ["33000167000101", "33592510000154", "00070698000111", "15073274000188"];
const CVM_FIXTURE_TICKERS = ["PETR3", "PETR4", "VALE3", "TGMA3", "ENGI11"];

// The recorded CVM samples, served under whichever year's name was asked.
// The statements files (cvm_fundamentals) answer as not generated yet; their
// own source has its own integration test.
function cvmFixtureResponse(input: string): Response {
  if (input.includes("/ITR/") || input.includes("/DFP/")) {
    return new Response("not found", { status: 404 });
  }
  const year = /_(\d{4})\.zip$/.exec(input)?.[1] ?? "";
  const bytes = (fixture: string) => new Uint8Array(readFileSync(path.join(CVM_FIXTURES, fixture)));
  const entries = input.includes("/IPE/")
    ? { [`ipe_cia_aberta_${year}.csv`]: bytes("ipe-sample.csv") }
    : {
        [`fca_cia_aberta_valor_mobiliario_${year}.csv`]: bytes("fca-valor-mobiliario-sample.csv"),
        [`fca_cia_aberta_geral_${year}.csv`]: bytes("fca-geral-sample.csv"),
      };
  return new Response(zipSync(entries), { status: 200 });
}

// Its own source has its own integration test.
function exchangeRateContextResponse(input: string): Response | undefined {
  if (input.includes("bcdata.sgs.11753/")) {
    return new Response(JSON.stringify([{ data: "01/05/2026", valor: "130.47" }]));
  }
  if (input.includes("markets.newyorkfed.org")) {
    return new Response(
      JSON.stringify({
        refRates: [{ effectiveDate: "2026-06-12", type: "EFFR", percentRate: 4.14 }],
      }),
    );
  }
  return undefined;
}

function fakeFetch(session: string): typeof fetch {
  return ((input: string, init?: RequestInit) => {
    if (input.includes("dados.cvm.gov.br")) {
      return Promise.resolve(cvmFixtureResponse(input));
    }
    if (input.includes("InstDados/SerHist")) {
      return Promise.resolve(
        new Response(buildCotahistFixture(session) as unknown as BodyInit, { status: 200 }),
      );
    }
    if (input.includes("bdi/table/export")) {
      return Promise.resolve(
        new Response(buildInstrumentsFixture(registrySessionOf(init)), { status: 200 }),
      );
    }
    const context = exchangeRateContextResponse(input);
    if (context) {
      return Promise.resolve(context);
    }
    if (input.includes("bcdata.sgs")) {
      return Promise.resolve(new Response(buildSgsFixture(input), { status: 200 }));
    }
    if (input.includes("indexStatisticsProxy")) {
      return Promise.resolve(new Response(buildIndexYearFixture(), { status: 200 }));
    }
    return Promise.resolve(new Response("not found", { status: 404 }));
  }) as unknown as typeof fetch;
}

// Same shape as fakeFetch, but derives the requested session from the URL
// instead of closing over a single one, so it can answer for any of the
// sessions a gap-draining invocation attempts in one call.
function fakeFetchAnySession(): typeof fetch {
  return ((input: string, init?: RequestInit) => {
    if (input.includes("dados.cvm.gov.br")) {
      return Promise.resolve(cvmFixtureResponse(input));
    }
    const cotahistMatch = /COTAHIST_D(\d{2})(\d{2})(\d{4})\.ZIP/.exec(input);
    if (cotahistMatch) {
      const [, dd = "", mm = "", yyyy = ""] = cotahistMatch;
      return Promise.resolve(
        new Response(buildCotahistFixture(`${yyyy}-${mm}-${dd}`) as unknown as BodyInit, {
          status: 200,
        }),
      );
    }
    if (input.includes("bdi/table/export")) {
      return Promise.resolve(
        new Response(buildInstrumentsFixture(registrySessionOf(init)), { status: 200 }),
      );
    }
    const context = exchangeRateContextResponse(input);
    if (context) {
      return Promise.resolve(context);
    }
    if (input.includes("bcdata.sgs")) {
      const finalDate = new URL(input).searchParams.get("dataFinal") ?? "";
      return Promise.resolve(
        new Response(JSON.stringify([{ data: finalDate, valor: "0.05" }]), { status: 200 }),
      );
    }
    if (input.includes("indexStatisticsProxy")) {
      return Promise.resolve(new Response(buildIndexYearFixture(), { status: 200 }));
    }
    return Promise.resolve(new Response("not found", { status: 404 }));
  }) as unknown as typeof fetch;
}

const OLDER_SESSION = "2026-06-12";
// Wide enough to cover every session the gap-draining test's
// RECENT_SESSION_WINDOW can reach back to from TEST_SESSION.
const WINDOW_FLOOR = "2026-05-01";
const FAR_ISIN = "BRZZZTOPFAR1";

async function cleanup(): Promise<void> {
  const db = getDb();
  await db.delete(candles).where(inArray(candles.ticker, [STOCK_TICKER, LOT_QUOTED_TICKER]));
  await db
    .delete(impliedVolatilityIndexPoints)
    .where(eq(impliedVolatilityIndexPoints.underlying, "IBOV11"));
  await db.delete(optionDailyPrices).where(eq(optionDailyPrices.ticker, OPTION_TICKER));
  await db.delete(optionSeries).where(eq(optionSeries.isin, OPTION_ISIN));
  await db
    .delete(ingestionRuns)
    .where(and(gte(ingestionRuns.session, WINDOW_FLOOR), lte(ingestionRuns.session, TEST_SESSION)));
  await db.delete(macroPoints).where(eq(macroPoints.date, OLDER_SESSION));
  await db.delete(optionSeries).where(eq(optionSeries.isin, FAR_ISIN));
  await db.delete(cashDistributionIssuers).where(eq(cashDistributionIssuers.issuer, "ZZT3"));
  await db
    .delete(tradingSessions)
    .where(and(gte(tradingSessions.date, "2028-01-01"), lte(tradingSessions.date, "2037-12-31")));
  for (let year = 2024; year <= 2036; year += 1) {
    await db.delete(ingestionRuns).where(eq(ingestionRuns.session, calendarMarkerSession(year)));
  }
  await db.delete(macroPoints).where(eq(macroPoints.date, TEST_SESSION));
  await db.delete(exchangeRates).where(lte(exchangeRates.date, TEST_SESSION));
  await db.delete(exchangeRateContext);
  await db.delete(companyFilings).where(inArray(companyFilings.cnpj, CVM_FIXTURE_CNPJS));
  await db.delete(companyTickers).where(inArray(companyTickers.ticker, CVM_FIXTURE_TICKERS));
  await db.delete(companySectors);
  await db.delete(cvmStatementFiles);
  await db.delete(listedShares);
  // `indexes` floors its first-ever backfill at SGS_DEFAULT_SINCE (2024-01-01), well outside
  // WINDOW_FLOOR/TEST_SESSION, and must never leak a succeeded run into another test's own
  // backfill decision.
  await db.delete(candles).where(eq(candles.ticker, "IBOV11"));
  await db.delete(ingestionRuns).where(eq(ingestionRuns.source, "indexes"));
}

// Both before and after: the "drains" test below deliberately writes candles
// and ingestion runs for this same ticker across the whole gap window, and a
// query that expected exactly one such row (below) is otherwise fragile
// against any stray leftover from a run that failed mid-test.
beforeEach(cleanup);
afterEach(async () => {
  computeIvIndexForSessionMock.mockReset();
  maxOptionSeriesExpiryMock.mockClear();
  await cleanup();
});

describe("ingest", () => {
  it("deletes a stored calendar date its year no longer lists, even on a run whose markers already succeeded", async () => {
    const db = getDb();
    const options = {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetch(TEST_SESSION),
    };
    await ingest(db, options);
    const unlisted = "2026-06-13";
    await db.insert(tradingSessions).values({
      date: unlisted,
      open: new Date(`${unlisted}T13:00:00.000Z`),
      close: new Date(`${unlisted}T20:00:00.000Z`),
    });
    const [before] = await db
      .select({ asOf: tradingSessions.asOf })
      .from(tradingSessions)
      .where(eq(tradingSessions.date, TEST_SESSION));

    try {
      const result = await ingest(db, options);

      const calendar = result.sources.find((s) => s.source === "calendar");
      expect(calendar?.skipped).toBe(false);
      expect(calendar?.error).toBeUndefined();
      const [removed] = await db
        .select()
        .from(tradingSessions)
        .where(eq(tradingSessions.date, unlisted));
      expect(removed).toBeUndefined();
      const [after] = await db
        .select({ asOf: tradingSessions.asOf })
        .from(tradingSessions)
        .where(eq(tradingSessions.date, TEST_SESSION));
      expect(after?.asOf.getTime()).toBeGreaterThan(before?.asOf.getTime() ?? Infinity);
    } finally {
      await db.delete(tradingSessions).where(eq(tradingSessions.date, unlisted));
    }
  });

  it("blocks the delete and reports it on the calendar outcome when a candle exists on the removed date", async () => {
    const db = getDb();
    const options = {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetch(TEST_SESSION),
    };
    await ingest(db, options);
    const unlisted = "2026-06-13";
    await db.insert(tradingSessions).values({
      date: unlisted,
      open: new Date(`${unlisted}T13:00:00.000Z`),
      close: new Date(`${unlisted}T20:00:00.000Z`),
    });
    await ensureMonthlyPartition(db, "candles", unlisted);
    await db.insert(candles).values({
      ticker: STOCK_TICKER,
      timeframe: "1d",
      session: unlisted,
      asOf: new Date(`${unlisted}T22:00:00.000Z`),
      open: "10",
      high: "10",
      low: "10",
      close: "10",
      tradedQuantity: 1,
    });

    try {
      const result = await ingest(db, options);

      const calendar = result.sources.find((s) => s.source === "calendar");
      expect(calendar?.skipped).toBe(false);
      expect(calendar?.error).toContain(unlisted);
      expect(result.ok).toBe(false);
      const [stillThere] = await db
        .select()
        .from(tradingSessions)
        .where(eq(tradingSessions.date, unlisted));
      expect(stillThere).toBeDefined();
    } finally {
      await db
        .delete(candles)
        .where(and(eq(candles.ticker, STOCK_TICKER), eq(candles.session, unlisted)));
      await db.delete(tradingSessions).where(eq(tradingSessions.date, unlisted));
    }
  });

  it("ingests every source for the target session and records a run per source", async () => {
    const db = getDb();
    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetch(TEST_SESSION),
    });

    expect(result.session).toBe(TEST_SESSION);
    expect(result.sources.map((s) => s.source).sort()).toEqual(
      [
        "calendar",
        "cotahist",
        "cvm_filings",
        "cvm_fundamentals",
        "exchange_rate_context",
        "indexes",
        "instruments",
        "iv_index",
        "ptax",
        "proventos",
        "sgs",
      ].sort(),
    );
    expect(result.ok).toBe(true);
    expect(result.sources.every((s) => s.error === undefined)).toBe(true);
    expect(result.sources.find((s) => s.source === "iv_index")?.newestSessionComputed).toBe(true);
    const ptax = result.sources.find((s) => s.source === "ptax");
    expect(ptax?.rowCount).toBeGreaterThan(0);
    const indexes = result.sources.find((s) => s.source === "indexes");
    expect(indexes?.rowCount).toBeGreaterThan(0);

    const [indexCandle] = await db
      .select()
      .from(candles)
      .where(and(eq(candles.ticker, "IBOV11"), eq(candles.session, TEST_SESSION)));
    expect(indexCandle).toMatchObject({
      open: "100000.000000",
      high: "100000.000000",
      low: "100000.000000",
      close: "100000.000000",
      tradedQuantity: 0,
    });
    expect(indexCandle?.asOf.toISOString()).toBe("2026-06-15T20:00:00.000Z");

    const [candleRow] = await db
      .select()
      .from(candles)
      .where(and(eq(candles.ticker, STOCK_TICKER), eq(candles.session, TEST_SESSION)));
    expect(candleRow?.close).toBe("1.080000");
    expect(candleRow?.asOf.toISOString()).toBe("2026-06-15T20:00:00.000Z");

    const [optionPriceRow] = await db
      .select()
      .from(optionDailyPrices)
      .where(
        and(
          eq(optionDailyPrices.ticker, OPTION_TICKER),
          eq(optionDailyPrices.session, TEST_SESSION),
        ),
      );
    expect(optionPriceRow?.close).toBe("1.080000");
    expect(optionPriceRow?.right).toBe("call");
    expect(optionPriceRow?.strike).toBe("5.00000000");

    const [seriesRow] = await db
      .select()
      .from(optionSeries)
      .where(eq(optionSeries.isin, OPTION_ISIN));
    expect(seriesRow?.strike).toBe("5.00000000");
    expect(seriesRow?.ticker).toBe(OPTION_TICKER);
  });

  describe("a bank day B3 stays closed on (2026-12-24)", () => {
    const yearEnd = ["2026-12-23", "2026-12-24", "2026-12-28"];
    const deleteYearEnd = async () => {
      const db = getDb();
      await db.delete(macroPoints).where(inArray(macroPoints.date, yearEnd));
      await db.delete(ingestionRuns).where(eq(ingestionRuns.session, "2026-12-28"));
    };
    beforeEach(async () => {
      await deleteYearEnd();
      await getDb()
        .insert(macroPoints)
        .values(
          (["cdi", "selic", "ipca"] as const).map((series) => ({
            series,
            date: "2026-12-23",
            asOf: new Date("2026-12-28T13:00:00.000Z"),
            annualRate: "0.13649989",
          })),
        );
    });
    afterEach(deleteYearEnd);

    const ingestYearEnd = async (publishedDays: string[]) => {
      const base = fakeFetch("2026-12-28");
      const result = await ingest(getDb(), {
        session: "2026-12-28",
        now: new Date("2026-12-29T01:00:00.000Z"),
        fetchImpl: ((input: string, init?: RequestInit) =>
          /bcdata\.sgs\.(12|432|13522)\//.test(input)
            ? Promise.resolve(
                new Response(
                  JSON.stringify(publishedDays.map((data) => ({ data, valor: "0.05" }))),
                ),
              )
            : base(input, init)) as unknown as typeof fetch,
      });
      return result.sources.find((source) => source.source === "sgs");
    };
    const storedCdi = () =>
      getDb()
        .select({ date: macroPoints.date, asOf: macroPoints.asOf })
        .from(macroPoints)
        .where(and(eq(macroPoints.series, "cdi"), inArray(macroPoints.date, yearEnd)))
        .orderBy(macroPoints.date);

    it("stores its CDI, visible at the next session's open", async () => {
      const sgs = await ingestYearEnd(["24/12/2026", "28/12/2026"]);

      expect(sgs?.error).toBeUndefined();
      expect(sgs?.pending).toBeUndefined();
      expect(await storedCdi()).toEqual([
        { date: "2026-12-23", asOf: new Date("2026-12-28T13:00:00.000Z") },
        { date: "2026-12-24", asOf: new Date("2026-12-28T13:00:00.000Z") },
        { date: "2026-12-28", asOf: new Date("2026-12-29T13:00:00.000Z") },
      ]);
    });

    it("keeps the next session pending when Bacen has only that day's CDI", async () => {
      const sgs = await ingestYearEnd(["24/12/2026"]);
      expect(sgs?.error).toBeUndefined();
      expect(sgs?.pending).toBe(true);
      expect((await storedCdi()).map((point) => point.date)).toEqual(["2026-12-23", "2026-12-24"]);

      const later = await ingestYearEnd(["28/12/2026"]);
      expect(later?.pending).toBeUndefined();
      expect((await storedCdi()).map((point) => point.date)).toEqual(yearEnd);
    });
  });

  it("reports sgs pending, not failed, when Bacen has not published the session's CDI yet, and fills it on a later run", async () => {
    const db = getDb();
    const published = fakeFetch(TEST_SESSION);
    const cdiNotPublished = ((input: string, init?: RequestInit) =>
      input.includes("bcdata.sgs.12/")
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                erro: {
                  statusCode: 404,
                  detail:
                    "br.gov.bcb.pec.sgs.comum.excecoes.SGSNegocioException: Value(s) not found",
                },
              }),
              { status: 404 },
            ),
          )
        : published(input, init)) as unknown as typeof fetch;
    const sgsRuns = () =>
      db
        .select()
        .from(ingestionRuns)
        .where(and(eq(ingestionRuns.source, "sgs"), eq(ingestionRuns.session, TEST_SESSION)));

    const first = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: cdiNotPublished,
    });

    expect(first.ok).toBe(true);
    const sgs = first.sources.find((source) => source.source === "sgs");
    expect(sgs).toMatchObject({ pending: true, skipped: false });
    expect(sgs?.error).toBeUndefined();
    expect(await sgsRuns()).toEqual([]);

    const second = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T23:00:00.000Z`),
      fetchImpl: published,
    });

    expect(second.sources.find((source) => source.source === "sgs")?.pending).toBeUndefined();
    expect((await sgsRuns()).map((run) => run.status)).toEqual(["succeeded"]);
    const [cdi] = await db
      .select()
      .from(macroPoints)
      .where(and(eq(macroPoints.series, "cdi"), eq(macroPoints.date, TEST_SESSION)));
    expect(cdi).toBeDefined();
  });

  it("reports sgs pending, not failed, when Bacen sends its not-found body with a 200 (#289)", async () => {
    const db = getDb();
    await db
      .delete(macroPoints)
      .where(and(eq(macroPoints.series, "cdi"), eq(macroPoints.date, TEST_SESSION)));
    await db
      .delete(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "sgs"), eq(ingestionRuns.session, TEST_SESSION)));
    const published = fakeFetch(TEST_SESSION);
    const notFoundWithOk = ((input: string, init?: RequestInit) =>
      input.includes("bcdata.sgs.12/")
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                erro: { statusCode: 404, detail: "SGSNegocioException: Value(s) not found" },
              }),
              { status: 200 },
            ),
          )
        : published(input, init)) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: notFoundWithOk,
    });

    expect(result.ok).toBe(true);
    const sgs = result.sources.find((source) => source.source === "sgs");
    expect(sgs).toMatchObject({ pending: true, skipped: false });
    expect(sgs?.error).toBeUndefined();
  });

  it("keeps only the newest gap pending: an older session whose CDI is still unpublished fails", async () => {
    const db = getDb();
    await db
      .delete(macroPoints)
      .where(and(eq(macroPoints.series, "cdi"), gte(macroPoints.date, WINDOW_FLOOR)));
    const anySession = fakeFetchAnySession();
    const cdiNeverPublished = ((input: string, init?: RequestInit) =>
      input.includes("bcdata.sgs.12/")
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                erro: { statusCode: 404, detail: "SGSNegocioException: Value(s) not found" },
              }),
              { status: 404 },
            ),
          )
        : anySession(input, init)) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: cdiNeverPublished,
    });

    const sgs = result.sources.find((source) => source.source === "sgs");
    expect(sgs?.pending).toBe(true);
    expect(sgs?.error).toContain("SGS has not published cdi");
    expect(result.ok).toBe(false);
    const sgsRuns = await db
      .select({ session: ingestionRuns.session, status: ingestionRuns.status })
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.source, "sgs"),
          gte(ingestionRuns.session, WINDOW_FLOOR),
          lte(ingestionRuns.session, TEST_SESSION),
        ),
      );
    expect(sgsRuns.length).toBeGreaterThan(0);
    expect(sgsRuns.every((run) => run.status === "failed")).toBe(true);
    expect(sgsRuns.map((run) => run.session)).not.toContain(TEST_SESSION);
  }, 120_000);

  describe("limits of a nightly run (#517)", () => {
    const at = {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
    };
    const sessionsOfYear = (year: number) =>
      getDb()
        .select({ date: tradingSessions.date })
        .from(tradingSessions)
        .where(
          and(
            gte(tradingSessions.date, `${String(year)}-01-01`),
            lte(tradingSessions.date, `${String(year)}-12-31`),
          ),
        );
    const listSeriesExpiring = (expiry: string) =>
      getDb()
        .insert(optionSeries)
        .values({
          isin: FAR_ISIN,
          ticker: "ZZTA100",
          underlying: "ZZT3",
          right: "call",
          strike: "10",
          expiry,
          style: "american",
          asOf: new Date(`${TEST_SESSION}T13:00:00.000Z`),
        });
    const calendarOf = (result: IngestOutcome) =>
      result.sources.find((source) => source.source === "calendar");

    it("defers cotahist past its start deadline, reports no session and still runs the rest", async () => {
      const base = fakeFetch(TEST_SESSION);
      let cotahistRequests = 0;
      const hanging = ((input: string, init?: RequestInit) => {
        if (!input.includes("InstDados/SerHist")) {
          return base(input, init);
        }
        cotahistRequests += 1;
        return new Promise<Response>(() => undefined);
      }) as unknown as typeof fetch;

      const result = await ingest(getDb(), { ...at, fetchImpl: hanging, cotahistBudgetMs: 0 });

      const cotahist = result.sources.find((source) => source.source === "cotahist");
      expect(cotahist).toMatchObject({ pending: true, deferred: 1, rowCount: 0 });
      expect(cotahistRequests).toBe(0);
      expect(result.session).toBeNull();
      expect(result.okSessions).toEqual([]);
      for (const source of ["instruments", "sgs", "ptax", "indexes"] as const) {
        const outcome = result.sources.find((entry) => entry.source === source);
        expect(outcome).toMatchObject({ skipped: false });
        expect(outcome?.error).toBeUndefined();
      }
    });

    it("sends a signal with every request of every source", async () => {
      const base = fakeFetch(TEST_SESSION);
      const requests: { url: string; signal: boolean }[] = [];
      const recording = ((input: string, init?: RequestInit) => {
        requests.push({ url: input, signal: init?.signal instanceof AbortSignal });
        return base(input, init);
      }) as unknown as typeof fetch;

      await ingest(getDb(), {
        ...at,
        fetchImpl: recording,
        cashDistributionCandidateTickers: ["ZZT3"],
      });

      for (const part of [
        "InstDados/SerHist",
        "bdi/table/export",
        "indexStatisticsProxy",
        "bcdata.sgs.12/",
        "bcdata.sgs.1/",
        "bcdata.sgs.11753/",
        "markets.newyorkfed.org",
        "/IPE/",
        "/ITR/",
        "listedCompaniesProxy",
      ]) {
        expect(
          requests.some((request) => request.url.includes(part)),
          part,
        ).toBe(true);
      }
      expect(requests.filter((request) => !request.signal)).toEqual([]);
    });

    it("loads the calendar through next year when no series is listed further", async () => {
      await ingest(getDb(), { ...at, fetchImpl: fakeFetch(TEST_SESSION) });

      expect((await sessionsOfYear(2027)).length).toBeGreaterThan(200);
      expect(await sessionsOfYear(2028)).toEqual([]);
    });

    it("loads the calendar through the furthest listed expiry", async () => {
      await listSeriesExpiring("2028-01-21");

      const result = await ingest(getDb(), { ...at, fetchImpl: fakeFetch(TEST_SESSION) });

      expect(calendarOf(result)?.error).toBeUndefined();
      expect((await sessionsOfYear(2028)).length).toBeGreaterThan(200);
      expect(await sessionsOfYear(2029)).toEqual([]);
    });

    it("loads no more than ten years ahead for an absurd expiry", async () => {
      await listSeriesExpiring("2099-01-16");

      await ingest(getDb(), { ...at, fetchImpl: fakeFetch(TEST_SESSION) });

      expect((await sessionsOfYear(2036)).length).toBeGreaterThan(200);
      expect(await sessionsOfYear(2037)).toEqual([]);
    });

    it("reports a failed expiry read and still loads through next year", async () => {
      maxOptionSeriesExpiryMock.mockRejectedValueOnce(new Error("connection lost"));

      const result = await ingest(getDb(), { ...at, fetchImpl: fakeFetch(TEST_SESSION) });

      expect(calendarOf(result)?.error).toContain("connection lost");
      expect((await sessionsOfYear(2027)).length).toBeGreaterThan(200);
    });

    it("keeps ptax pending when a pair has only the day before, and completes it later", async () => {
      const base = fakeFetch(TEST_SESSION);
      const askedFrom: string[] = [];
      const usdAnswering = (days: string[]) =>
        ((input: string, init?: RequestInit) => {
          if (!input.includes("bcdata.sgs.1/")) {
            return base(input, init);
          }
          askedFrom.push(new URL(input).searchParams.get("dataInicial") ?? "");
          return Promise.resolve(
            new Response(JSON.stringify(days.map((data) => ({ data, valor: "5.10" })))),
          );
        }) as unknown as typeof fetch;
      const usdDates = async () =>
        (
          await getDb()
            .select({ date: exchangeRates.date })
            .from(exchangeRates)
            .where(eq(exchangeRates.pair, "USDBRL"))
            .orderBy(exchangeRates.date)
        ).map((row) => row.date);
      const ptaxRuns = () =>
        getDb()
          .select({ status: ingestionRuns.status })
          .from(ingestionRuns)
          .where(and(eq(ingestionRuns.source, "ptax"), eq(ingestionRuns.session, TEST_SESSION)));
      const ptaxOf = (result: IngestOutcome) =>
        result.sources.find((source) => source.source === "ptax");

      const first = await ingest(getDb(), { ...at, fetchImpl: usdAnswering(["12/06/2026"]) });

      expect(ptaxOf(first)).toMatchObject({ pending: true });
      expect(ptaxOf(first)?.error).toBeUndefined();
      expect(await ptaxRuns()).toEqual([]);
      expect(await usdDates()).toEqual(["2026-06-12"]);

      askedFrom.length = 0;
      const second = await ingest(getDb(), { ...at, fetchImpl: usdAnswering(["15/06/2026"]) });

      expect(ptaxOf(second)?.pending).toBeUndefined();
      expect(await ptaxRuns()).toEqual([{ status: "succeeded" }]);
      expect(askedFrom).toEqual(["13/06/2026"]);
      expect(await usdDates()).toEqual(["2026-06-12", "2026-06-15"]);
    });
  });

  it("reports ptax pending, not failed, when Bacen has not published USDBRL yet, and fills it on a later run", async () => {
    const db = getDb();
    const published = fakeFetch(TEST_SESSION);
    const usdNotPublished = ((input: string, init?: RequestInit) =>
      input.includes("bcdata.sgs.1/")
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                erro: {
                  statusCode: 404,
                  detail:
                    "br.gov.bcb.pec.sgs.comum.excecoes.SGSNegocioException: Value(s) not found",
                },
              }),
              { status: 404 },
            ),
          )
        : published(input, init)) as unknown as typeof fetch;
    const ptaxRuns = () =>
      db
        .select()
        .from(ingestionRuns)
        .where(and(eq(ingestionRuns.source, "ptax"), eq(ingestionRuns.session, TEST_SESSION)));

    const first = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: usdNotPublished,
    });

    const ptax = first.sources.find((source) => source.source === "ptax");
    expect(ptax).toMatchObject({ pending: true, skipped: false });
    expect(ptax?.error).toBeUndefined();
    expect(await ptaxRuns()).toEqual([]);

    const second = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T23:00:00.000Z`),
      fetchImpl: published,
    });

    expect(second.sources.find((source) => source.source === "ptax")?.pending).toBeUndefined();
    expect((await ptaxRuns()).map((run) => run.status)).toEqual(["succeeded"]);
    const [usd] = await db
      .select()
      .from(exchangeRates)
      .where(and(eq(exchangeRates.pair, "USDBRL"), eq(exchangeRates.date, TEST_SESSION)));
    expect(usd).toBeDefined();
  });

  it("fails an older ptax gap whose PTAX never publishes, while the newest gap stays pending (mirrors sgs, #216)", async () => {
    const db = getDb();
    const anySession = fakeFetchAnySession();
    const usdNeverPublished = ((input: string, init?: RequestInit) =>
      input.includes("bcdata.sgs.1/")
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                erro: { statusCode: 404, detail: "SGSNegocioException: Value(s) not found" },
              }),
              { status: 404 },
            ),
          )
        : anySession(input, init)) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: usdNeverPublished,
    });

    const ptax = result.sources.find((source) => source.source === "ptax");
    expect(ptax?.pending).toBe(true);
    expect(ptax?.error).toContain("SGS has not published PTAX");
  }, 120_000);

  it("reports indexes pending, not failed, when B3 has not published the session yet, writes earlier rows, and never marks it succeeded", async () => {
    const db = getDb();
    const published = fakeFetch(TEST_SESSION);
    const indexNotPublished = ((input: string, init?: RequestInit) =>
      input.includes("indexStatisticsProxy")
        ? Promise.resolve(new Response('{"min":null,"max":null,"results":null}', { status: 200 }))
        : published(input, init)) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: indexNotPublished,
    });

    const indexes = result.sources.find((source) => source.source === "indexes");
    expect(indexes).toMatchObject({ pending: true, skipped: false });
    expect(indexes?.error).toBeUndefined();
    const indexRuns = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "indexes"), eq(ingestionRuns.session, TEST_SESSION)));
    expect(indexRuns).toEqual([]);
  });

  it("fails an older indexes gap whose B3 document never lists it, while the newest gap stays pending", async () => {
    const db = getDb();
    const anySession = fakeFetchAnySession();
    const indexAlwaysEmpty = ((input: string, init?: RequestInit) =>
      input.includes("indexStatisticsProxy")
        ? Promise.resolve(new Response('{"min":null,"max":null,"results":null}', { status: 200 }))
        : anySession(input, init)) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: indexAlwaysEmpty,
    });

    const indexes = result.sources.find((source) => source.source === "indexes");
    expect(indexes?.pending).toBe(true);
    expect(indexes?.error).toContain("B3 index statistics has not published IBOV");
    const indexRuns = await db
      .select({ session: ingestionRuns.session, status: ingestionRuns.status })
      .from(ingestionRuns)
      .where(eq(ingestionRuns.source, "indexes"));
    expect(indexRuns.some((run) => run.status === "failed")).toBe(true);
    expect(indexRuns.map((run) => run.session)).not.toContain(TEST_SESSION);
  }, 120_000);

  it("skips a published date with no trading session and counts it, not a write", async () => {
    const db = getDb();
    const published = fakeFetch(TEST_SESSION);
    const withHoliday = ((input: string, init?: RequestInit) =>
      input.includes("indexStatisticsProxy")
        ? Promise.resolve(
            new Response(buildIndexYearFixture(), {
              status: 200,
              headers: { "x-fixture": "weekend-included" },
            }),
          )
        : published(input, init)) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: withHoliday,
    });

    const indexes = result.sources.find((source) => source.source === "indexes");
    // The fixture publishes days 1..28 of every month (buildIndexYearFixture), which always
    // includes at least one weekend day across 2024..2026 that the ANBIMA calendar never lists
    // as a trading session.
    expect(indexes?.skippedRows).toBeGreaterThan(0);
  });

  it("writes no candle from COTAHIST's own IBOV11 line, and still scales another row quoted per lot (#462)", async () => {
    const db = getDb();
    const published = fakeFetch(TEST_SESSION);
    const indexLineOnly = ((input: string, init?: RequestInit) => {
      if (input.includes("InstDados/SerHist")) {
        return Promise.resolve(
          new Response(buildCotahistFixture(TEST_SESSION, true) as unknown as BodyInit),
        );
      }
      return input.includes("indexStatisticsProxy")
        ? Promise.resolve(new Response('{"min":null,"max":null,"results":null}'))
        : published(input, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: indexLineOnly,
    });

    expect(result.sources.find((s) => s.source === "cotahist")?.error).toBeUndefined();
    expect(await db.select().from(candles).where(eq(candles.ticker, "IBOV11"))).toEqual([]);
    const [lotQuoted] = await db
      .select()
      .from(candles)
      .where(eq(candles.ticker, LOT_QUOTED_TICKER));
    expect(lotQuoted?.close).toBe("0.001080");
  });

  it("overwrites wrong IBOV11 candles on a past and on the newest session, reopens their IV index, and writes nothing on the next run (#462)", async () => {
    const db = getDb();
    const pastSession = "2025-03-10";
    const correctSession = "2025-03-11";
    const nextSession = "2026-06-16";
    for (const session of [pastSession, correctSession, TEST_SESSION]) {
      await ensureMonthlyPartition(db, "candles", session);
      const isCorrect = session === correctSession;
      const price = isCorrect ? "103011" : "1670.60";
      await db.insert(candles).values({
        ticker: "IBOV11",
        timeframe: "1d",
        session,
        asOf: new Date(`${session}T20:00:00.000Z`),
        open: price,
        high: price,
        low: price,
        close: price,
        tradedQuantity: isCorrect ? 0 : 30689,
      });
      await db.insert(impliedVolatilityIndexPoints).values({
        underlying: "IBOV11",
        session,
        asOf: new Date(`${session}T20:00:00.000Z`),
        impliedVolatility: "0.2",
        method: "atm_30d_variance_interpolated",
      });
    }
    await db.insert(ingestionRuns).values(
      [pastSession, correctSession].map((session) => ({
        source: "iv_index" as const,
        session,
        status: "succeeded" as const,
        startedAt: new Date(`${session}T22:00:00.000Z`),
        finishedAt: new Date(`${session}T22:01:00.000Z`),
        rowCount: 1,
      })),
    );
    const levels = () =>
      db
        .select({
          session: candles.session,
          close: candles.close,
          quantity: candles.tradedQuantity,
        })
        .from(candles)
        .where(eq(candles.ticker, "IBOV11"))
        .orderBy(asc(candles.session));

    try {
      const first = await ingest(db, {
        session: TEST_SESSION,
        now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
        fetchImpl: fetchWithEveryIndexDay(TEST_SESSION),
      });

      expect(first.ok).toBe(true);
      expect(first.sources.find((s) => s.source === "indexes")?.correctedRows).toBe(2);
      const afterFirst = await levels();
      expect(afterFirst[0]?.session).toBe("2024-01-02");
      expect(afterFirst.at(-1)?.session).toBe(TEST_SESSION);
      const closeOf = (session: string) => `1${session.slice(5, 7)}0${session.slice(8, 10)}.000000`;
      expect(
        afterFirst.every((row) => row.close === closeOf(row.session) && row.quantity === 0),
      ).toBe(true);
      const points = await db
        .select({
          session: impliedVolatilityIndexPoints.session,
          stale: impliedVolatilityIndexPoints.stale,
        })
        .from(impliedVolatilityIndexPoints)
        .where(eq(impliedVolatilityIndexPoints.underlying, "IBOV11"))
        .orderBy(asc(impliedVolatilityIndexPoints.session));
      expect(points.slice(0, 2)).toEqual([
        { session: pastSession, stale: true },
        { session: correctSession, stale: false },
      ]);
      const ivRuns = await db
        .select({ session: ingestionRuns.session })
        .from(ingestionRuns)
        .where(
          and(
            eq(ingestionRuns.source, "iv_index"),
            inArray(ingestionRuns.session, [pastSession, correctSession]),
          ),
        );
      expect(ivRuns).toEqual([{ session: correctSession }]);

      await db.delete(ingestionRuns).where(eq(ingestionRuns.source, "indexes"));
      const second = await ingest(db, {
        session: TEST_SESSION,
        now: new Date(`${TEST_SESSION}T23:00:00.000Z`),
        fetchImpl: fetchWithEveryIndexDay(TEST_SESSION),
      });
      const secondIndexes = second.sources.find((s) => s.source === "indexes");
      expect(secondIndexes).toMatchObject({ skipped: false, rowCount: 0 });
      expect(secondIndexes).not.toHaveProperty("error");
      expect(secondIndexes).not.toHaveProperty("pending");
      expect(secondIndexes).not.toHaveProperty("correctedRows");

      let indexRequests = 0;
      const third = await ingest(db, {
        session: nextSession,
        now: new Date(`${nextSession}T22:00:00.000Z`),
        fetchImpl: fetchWithEveryIndexDay(nextSession, () => {
          indexRequests += 1;
        }),
      });
      expect(third.sources.find((s) => s.source === "indexes")?.rowCount).toBe(1);
      expect(indexRequests).toBe(1);
    } finally {
      await db
        .delete(ingestionRuns)
        .where(inArray(ingestionRuns.session, [pastSession, correctSession, nextSession]));
    }
  });

  it("still reports corrected levels when an older session then fails as unpublished (#462)", async () => {
    const db = getDb();
    await ensureMonthlyPartition(db, "candles", OLDER_SESSION);
    await db.insert(candles).values({
      ticker: "IBOV11",
      timeframe: "1d",
      session: "2026-05-04",
      asOf: new Date("2026-05-04T20:00:00.000Z"),
      open: "1670.60",
      high: "1670.60",
      low: "1670.60",
      close: "1670.60",
      tradedQuantity: 30689,
    });
    const anySession = fakeFetchAnySession();
    const onlyMayFourth = ((input: string, init?: RequestInit) =>
      input.includes("indexStatisticsProxy")
        ? Promise.resolve(
            new Response(JSON.stringify({ results: [{ day: 4, rateValue5: "100.000,00" }] })),
          )
        : anySession(input, init)) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: onlyMayFourth,
    });

    const indexes = result.sources.find((s) => s.source === "indexes");
    expect(indexes?.error).toContain("has not published IBOV");
    expect(indexes?.correctedRows).toBe(1);
  }, 120_000);

  it("corrects and reports a stored level B3 has since revised, in the year it reads (#462)", async () => {
    const db = getDb();
    const options = {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetch(TEST_SESSION),
    };
    await ingest(db, options);
    await db
      .update(candles)
      .set({ open: "99000", high: "99000", low: "99000", close: "99000" })
      .where(and(eq(candles.ticker, "IBOV11"), eq(candles.session, OLDER_SESSION)));
    await db.delete(ingestionRuns).where(eq(ingestionRuns.source, "indexes"));

    const result = await ingest(db, options);

    expect(result.sources.find((s) => s.source === "indexes")).toMatchObject({
      rowCount: 1,
      correctedRows: 1,
    });
    const [row] = await db
      .select()
      .from(candles)
      .where(and(eq(candles.ticker, "IBOV11"), eq(candles.session, OLDER_SESSION)));
    expect(row?.close).toBe("100000.000000");
  });

  it("leaves iv_index pending for a session indexes attempted this run and did not succeed on", async () => {
    const db = getDb();
    const published = fakeFetch(TEST_SESSION);
    const indexNotPublished = ((input: string, init?: RequestInit) =>
      input.includes("indexStatisticsProxy")
        ? Promise.resolve(new Response('{"min":null,"max":null,"results":null}', { status: 200 }))
        : published(input, init)) as unknown as typeof fetch;

    const first = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: indexNotPublished,
    });
    expect(first.sources.find((s) => s.source === "indexes")?.pending).toBe(true);
    expect(first.sources.find((s) => s.source === "iv_index")?.pending).toBe(true);

    const second = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T23:00:00.000Z`),
      fetchImpl: published,
    });
    expect(second.sources.find((s) => s.source === "indexes")?.pending).toBeUndefined();
    expect(second.sources.find((s) => s.source === "iv_index")?.newestSessionComputed).toBe(true);
  });

  it("is idempotent: re-running the same session changes nothing and skips already-succeeded sources", async () => {
    const db = getDb();
    const fetchSpy = fakeFetch(TEST_SESSION);
    await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fetchSpy,
    });

    const secondRun = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T23:00:00.000Z`),
      fetchImpl: fetchSpy,
    });

    expect(secondRun.sources.every((s) => s.skipped)).toBe(true);

    const candleRows = await db.select().from(candles).where(eq(candles.ticker, STOCK_TICKER));
    expect(candleRows).toHaveLength(1);

    const runs = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.session, TEST_SESSION), eq(ingestionRuns.status, "succeeded")));
    expect(runs).toHaveLength(10);
  });

  it("rejects a COTAHIST file whose DATA field does not match the requested session and records the run as failed", async () => {
    const db = getDb();
    const mismatchedFetch: typeof fetch = ((input: string, init?: RequestInit) => {
      if (input.includes("InstDados/SerHist")) {
        return Promise.resolve(
          new Response(buildCotahistFixture("2026-06-16") as unknown as BodyInit, {
            status: 200,
          }),
        );
      }
      return fakeFetch(TEST_SESSION)(input as unknown as RequestInfo, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: mismatchedFetch,
    });

    expect(result.ok).toBe(false);
    const cotahist = result.sources.find((s) => s.source === "cotahist");
    expect(cotahist?.error).toBeDefined();

    const [failedRun] = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "cotahist"), eq(ingestionRuns.session, TEST_SESSION)));
    expect(failedRun?.status).toBe("failed");
  });

  it("drains every gap in the window, oldest first, in one invocation instead of pinning on a single session", async () => {
    const db = getDb();

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetchAnySession(),
    });

    expect(result.ok).toBe(true);
    const cotahist = result.sources.find((s) => s.source === "cotahist");
    // rowCount sums stock + option rows per session across every drained gap.
    expect(cotahist?.rowCount).toBeGreaterThan(2);

    const succeededCotahistRuns = await db
      .select()
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.source, "cotahist"),
          eq(ingestionRuns.status, "succeeded"),
          gte(ingestionRuns.session, WINDOW_FLOOR),
          lte(ingestionRuns.session, TEST_SESSION),
        ),
      );
    const succeededSessions = succeededCotahistRuns.map((run) => run.session).sort();
    expect(succeededSessions).toContain(OLDER_SESSION);
    expect(succeededSessions).toContain(TEST_SESSION);
    expect(result.session).toBe(TEST_SESSION);

    const succeededCvmSessions = await db
      .select({ session: ingestionRuns.session })
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.source, "cvm_filings"),
          eq(ingestionRuns.status, "succeeded"),
          gte(ingestionRuns.session, WINDOW_FLOOR),
          lte(ingestionRuns.session, TEST_SESSION),
        ),
      );
    expect(succeededCvmSessions.map((run) => run.session).sort()).toEqual(succeededSessions);

    const secondRun = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetchAnySession(),
    });
    const secondCotahist = secondRun.sources.find((s) => s.source === "cotahist");
    expect(secondCotahist).toBeDefined();
    expect(secondCotahist?.skipped).toBe(true);
    expect(secondRun.session).toBe(TEST_SESSION);
  }, 120_000);

  it("reads the newest instruments gap first, then the older ones oldest first, over 20 sessions where cotahist takes 10 (#473)", async () => {
    const registrySessions: string[] = [];
    const cotahistUrls: string[] = [];
    const base = fakeFetchAnySession();
    const fetchImpl = ((input: string, init?: RequestInit) => {
      if (input.includes("bdi/table/export")) {
        const session = registrySessionOf(init);
        registrySessions.push(session);
        // Lists a share, so the listed-shares fill has nothing to read again.
        return Promise.resolve(new Response(buildCashInstrumentsFixture(session, 1000)));
      }
      if (input.includes("InstDados/SerHist")) {
        cotahistUrls.push(input);
      }
      return base(input, init);
    }) as unknown as typeof fetch;

    await ingest(getDb(), { now: new Date(`${TEST_SESSION}T22:00:00.000Z`), fetchImpl });

    expect(cotahistUrls).toHaveLength(10);
    expect(registrySessions).toHaveLength(20);
    expect(registrySessions[0]).toBe(TEST_SESSION);
    const older = registrySessions.slice(1);
    expect(older).toEqual([...older].sort());
    expect(older.at(-1)).toBe(OLDER_SESSION);
  }, 120_000);

  it("still reads the newest instruments session once the older ones' start budget is spent, and says it deferred them (#473)", async () => {
    const db = getDb();
    const registrySessions: string[] = [];
    const base = fakeFetchAnySession();
    const fetchImpl = ((input: string, init?: RequestInit) => {
      if (input.includes("bdi/table/export")) {
        const session = registrySessionOf(init);
        registrySessions.push(session);
        // Lists a share, so the listed-shares fill has nothing to read again.
        return Promise.resolve(new Response(buildCashInstrumentsFixture(session, 1000)));
      }
      return base(input, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl,
      instrumentsBudgetMs: 0,
    });

    expect(registrySessions).toEqual([TEST_SESSION]);
    expect(result.ok).toBe(true);
    const instruments = result.sources.find((s) => s.source === "instruments");
    expect(instruments).toMatchObject({ skipped: false, pending: true, deferred: 19 });
    expect(instruments?.error).toBeUndefined();
    const runs = await db
      .select()
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.source, "instruments"),
          gte(ingestionRuns.session, WINDOW_FLOOR),
          lte(ingestionRuns.session, TEST_SESSION),
        ),
      );
    expect(runs.map((run) => [run.session, run.status])).toEqual([[TEST_SESSION, "succeeded"]]);
  }, 120_000);

  it("downloads the CVM files once for every drained gap and keeps a CVM outage out of ok", async () => {
    const db = getDb();
    const urls: string[] = [];
    const base = fakeFetchAnySession();
    const counting = ((input: string, init?: RequestInit) => {
      urls.push(input);
      return base(input, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: counting,
    });

    expect(
      urls.filter((url) => url.includes("dados.cvm.gov.br/") && url.includes("/IPE/")),
    ).toEqual(["https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/IPE/DADOS/ipe_cia_aberta_2026.zip"]);
    expect(result.sources.find((s) => s.source === "cvm_filings")?.error).toBeUndefined();

    await db
      .delete(ingestionRuns)
      .where(inArray(ingestionRuns.source, ["cvm_filings", "cvm_fundamentals"]));
    const failing = ((input: string, init?: RequestInit) =>
      input.includes("dados.cvm.gov.br")
        ? Promise.resolve(new Response("down", { status: 503 }))
        : base(input, init)) as unknown as typeof fetch;
    const failed = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T23:00:00.000Z`),
      fetchImpl: failing,
    });

    expect(failed.ok).toBe(true);
    expect(failed.sources.find((s) => s.source === "cvm_filings")?.error).toMatch(
      /CVM fetch failed/,
    );
    expect(failed.sources.find((s) => s.source === "cvm_fundamentals")?.error).toMatch(
      /CVM fetch failed/,
    );
  }, 120_000);

  it("backfills one past year of CVM statements only when the owner's trigger asks (#408)", async () => {
    const db = getDb();
    const urls: string[] = [];
    const base = fakeFetch(TEST_SESSION);
    const counting = ((input: string, init?: RequestInit) => {
      urls.push(input);
      return base(input, init);
    }) as unknown as typeof fetch;
    const backfillUrls = () =>
      urls.filter(
        (url) => /_(2019|2020|2021|2022|2023|2024)\.zip$/.test(url) && /\/(ITR|DFP)\//.test(url),
      );

    await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: counting,
    });
    expect(backfillUrls()).toEqual([]);

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T23:00:00.000Z`),
      fetchImpl: counting,
      backfillCvmFundamentals: true,
    });
    expect(backfillUrls()).toEqual([
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_2024.zip",
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_2024.zip",
    ]);
    expect(result.sources.find((s) => s.source === "cvm_fundamentals")?.error).toBeUndefined();
    expect(result.ok).toBe(true);
  }, 120_000);

  it("defers the CVM statements, without downloading them, once their start budget has elapsed", async () => {
    const db = getDb();
    const urls: string[] = [];
    const base = fakeFetch(TEST_SESSION);
    const counting = ((input: string, init?: RequestInit) => {
      urls.push(input);
      return base(input, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: counting,
      cvmFundamentalsBudgetMs: 0,
      backfillCvmFundamentals: true,
    });

    expect(urls.some((url) => /\/(ITR|DFP)\//.test(url))).toBe(false);
    expect(result.sources.find((s) => s.source === "cvm_fundamentals")).toEqual({
      source: "cvm_fundamentals",
      skipped: false,
      rowCount: 0,
      pending: true,
      deferred: 1,
    });
    expect(result.ok).toBe(true);
  });

  it("defers the CVM filings, without downloading them, once their start budget has elapsed", async () => {
    const db = getDb();
    const urls: string[] = [];
    const base = fakeFetch(TEST_SESSION);
    const counting = ((input: string, init?: RequestInit) => {
      urls.push(input);
      return base(input, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: counting,
      cvmBudgetMs: 0,
    });

    expect(urls.some((url) => /dados\.cvm\.gov\.br.*\/(IPE|FCA)\//.test(url))).toBe(false);
    expect(result.sources.find((s) => s.source === "cvm_filings")).toEqual({
      source: "cvm_filings",
      skipped: false,
      rowCount: 0,
      pending: true,
      deferred: 1,
    });
    expect(result.ok).toBe(true);
  });

  it("reports session: null, not the latest closed session, when every drained gap fails", async () => {
    const db = getDb();
    const anySession = fakeFetchAnySession();
    const cotahistAlwaysFails: typeof fetch = ((input: string, init?: RequestInit) => {
      if (input.includes("InstDados/SerHist")) {
        return Promise.resolve(new Response("not found", { status: 404 }));
      }
      return anySession(input as unknown as RequestInfo, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: cotahistAlwaysFails,
    });

    expect(result.ok).toBe(false);
    const cotahist = result.sources.find((s) => s.source === "cotahist");
    expect(cotahist?.error).toBeDefined();
    expect(result.session).toBeNull();
  }, 120_000);

  it("reports iv_index pending, not failed, when cotahist has not succeeded for the session yet, and never writes a run row for it", async () => {
    const db = getDb();
    const cotahistFailsForSession: typeof fetch = ((input: string, init?: RequestInit) => {
      if (input.includes("InstDados/SerHist")) {
        return Promise.resolve(new Response("not found", { status: 404 }));
      }
      return fakeFetch(TEST_SESSION)(input as unknown as RequestInfo, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: cotahistFailsForSession,
    });

    const cotahist = result.sources.find((s) => s.source === "cotahist");
    expect(cotahist?.error).toBeDefined();
    const ivIndex = result.sources.find((s) => s.source === "iv_index");
    expect(ivIndex).toMatchObject({ pending: true, skipped: false, rowCount: 0 });
    expect(ivIndex?.error).toBeUndefined();

    const ivIndexRuns = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "iv_index"), eq(ingestionRuns.session, TEST_SESSION)));
    expect(ivIndexRuns).toEqual([]);
  });

  it("keeps a failing iv_index out of ok while its own outcome carries the error (#264)", async () => {
    const db = getDb();
    computeIvIndexForSessionMock.mockRejectedValueOnce(new Error("iv index exploded"));

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetch(TEST_SESSION),
    });

    expect(result.ok).toBe(true);
    expect(result.session).toBe(TEST_SESSION);
    expect(
      result.sources.filter((s) => s.source !== "iv_index").every((s) => s.error === undefined),
    ).toBe(true);
    const ivIndex = result.sources.find((s) => s.source === "iv_index");
    expect(ivIndex?.error).toContain("iv index exploded");
    expect(ivIndex?.newestSessionComputed).toBe(false);

    const [ivIndexRun] = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "iv_index"), eq(ingestionRuns.session, TEST_SESSION)));
    expect(ivIndexRun?.status).toBe("failed");
  });

  it("replays the recorded instruments registry instead of calling B3 when given a recordings directory", async () => {
    const db = getDb();
    const recordings = await mkdtemp(path.join(tmpdir(), "instruments-recordings-"));
    try {
      await writeFile(
        path.join(recordings, `${TEST_SESSION}.json`),
        buildInstrumentsFixture(TEST_SESSION),
      );
      const live = fakeFetch(TEST_SESSION);
      const registryRequests: string[] = [];
      const fetchImpl = ((input: string, init?: RequestInit) => {
        if (input.includes("arquivos.b3.com.br")) {
          registryRequests.push(input);
        }
        return live(input, init);
      }) as unknown as typeof fetch;

      const result = await ingest(db, {
        session: TEST_SESSION,
        now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
        fetchImpl,
        instrumentsRecordingsDirectory: recordings,
      });

      expect(registryRequests).toEqual([]);
      const instruments = result.sources.find((s) => s.source === "instruments");
      expect(instruments?.error).toBeUndefined();
      const [series] = await db
        .select()
        .from(optionSeries)
        .where(eq(optionSeries.isin, OPTION_ISIN));
      expect(series?.ticker).toBe(OPTION_TICKER);
    } finally {
      await rm(recordings, { recursive: true, force: true });
    }
  });

  it("writes the registry's listed shares beside its option series", async () => {
    const db = getDb();

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fetchWithRegistries((session) => buildCashInstrumentsFixture(session, 1000)),
    });

    const instruments = result.sources.find((s) => s.source === "instruments");
    expect(instruments).toMatchObject({ skipped: false, rowCount: 2 });
    expect(instruments?.error).toBeUndefined();
    expect(await db.select().from(listedShares)).toEqual([
      { ticker: LISTED_TICKER, shareClass: "on", shares: "1000", session: TEST_SESSION },
    ]);
    const [series] = await db.select().from(optionSeries).where(eq(optionSeries.isin, OPTION_ISIN));
    expect(series?.ticker).toBe(OPTION_TICKER);
  });

  it("fills an empty listed_shares from the newest session already ingested while B3 serves no new file", async () => {
    const db = getDb();
    await recordSucceededInstrumentsRun(OLDER_SESSION);
    const registryDates: string[] = [];

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fetchWithRegistries((session) => {
        registryDates.push(session);
        return session === OLDER_SESSION ? buildCashInstrumentsFixture(session, 1000) : null;
      }),
    });

    expect(registryDates).toEqual([TEST_SESSION, OLDER_SESSION]);
    const instruments = result.sources.find((s) => s.source === "instruments");
    expect(instruments?.error).toMatch(/download failed/);
    expect(instruments?.rowCount).toBe(1);
    expect(await db.select().from(listedShares)).toEqual([
      { ticker: LISTED_TICKER, shareClass: "on", shares: "1000", session: OLDER_SESSION },
    ]);
  });

  it("reads no registry for listed shares once the table has rows", async () => {
    const db = getDb();
    await recordSucceededInstrumentsRun(OLDER_SESSION);
    await db
      .insert(listedShares)
      .values({ ticker: "ZZZA3", shareClass: "on", shares: "1", session: OLDER_SESSION });
    const registryDates: string[] = [];

    await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fetchWithRegistries((session) => {
        registryDates.push(session);
        return null;
      }),
    });

    expect(registryDates).toEqual([TEST_SESSION]);
  });

  it("reports a failed listed-shares fill on the instruments outcome without undoing the session's read", async () => {
    const db = getDb();
    let downloads = 0;

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fetchWithRegistries((session) => {
        downloads += 1;
        return downloads === 1 ? buildInstrumentsFixture(session) : null;
      }),
    });

    expect(downloads).toBe(2);
    const instruments = result.sources.find((s) => s.source === "instruments");
    expect(instruments?.error).toMatch(/download failed/);
    const [run] = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "instruments"), eq(ingestionRuns.session, TEST_SESSION)));
    expect(run?.status).toBe("succeeded");
    const [series] = await db.select().from(optionSeries).where(eq(optionSeries.isin, OPTION_ISIN));
    expect(series?.ticker).toBe(OPTION_TICKER);
    expect(await db.select().from(listedShares)).toEqual([]);
  });

  it("still starts the sole (newest) iv_index session once its ordinary 40% start budget has elapsed, since only the 60% hard stop gates it", async () => {
    const db = getDb();

    const result = await ingest(db, {
      session: TEST_SESSION,
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl: fakeFetch(TEST_SESSION),
      ivIndexBudgetMs: 0,
    });

    const cotahist = result.sources.find((s) => s.source === "cotahist");
    expect(cotahist?.error).toBeUndefined();
    const instruments = result.sources.find((s) => s.source === "instruments");
    expect(instruments?.error).toBeUndefined();

    const ivIndex = result.sources.find((s) => s.source === "iv_index");
    expect(ivIndex?.error).toBeUndefined();
    expect(ivIndex?.skipped).toBe(false);

    const ivIndexRuns = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "iv_index"), eq(ingestionRuns.session, TEST_SESSION)));
    expect(ivIndexRuns).toHaveLength(1);
    expect(ivIndexRuns[0]?.status).toBe("succeeded");
  });

  it("defers older sgs gaps once their start budget has elapsed but still ingests the newest session, and iv_index runs after it (#298)", async () => {
    const db = getDb();
    const sgsFinalDates: string[] = [];
    const base = fakeFetchAnySession();
    // Only the macro SGS codes (12/432/13522), not PTAX's (1/21619): ptaxBudgetMs
    // below defers ptax's own older gaps too (docs/adr/0061), so this test
    // only needs to track the macro codes this assertion is actually about.
    const fetchImpl = ((input: string, init?: RequestInit) => {
      if (/bcdata\.sgs\.(12|432|13522)\//.test(input)) {
        sgsFinalDates.push(new URL(input).searchParams.get("dataFinal") ?? "");
      }
      return base(input as unknown as RequestInfo, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl,
      sgsBudgetMs: 0,
      ptaxBudgetMs: 0,
    });

    expect(result.ok).toBe(true);
    expect(sgsFinalDates.length).toBeGreaterThan(0);
    expect(new Set(sgsFinalDates)).toEqual(new Set(["15/06/2026"]));

    const sgs = result.sources.find((s) => s.source === "sgs");
    expect(sgs?.error).toBeUndefined();
    expect(sgs).toMatchObject({ skipped: false, pending: true });
    expect(sgs?.deferred).toBeGreaterThan(0);

    const sgsRuns = await db
      .select()
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.source, "sgs"),
          gte(ingestionRuns.session, WINDOW_FLOOR),
          lte(ingestionRuns.session, TEST_SESSION),
        ),
      );
    expect(sgsRuns.map((run) => [run.session, run.status])).toEqual([[TEST_SESSION, "succeeded"]]);

    const ivIndex = result.sources.find((s) => s.source === "iv_index");
    expect(ivIndex?.error).toBeUndefined();
    expect(computeIvIndexForSessionMock).toHaveBeenCalledWith(
      expect.anything(),
      TEST_SESSION,
      expect.anything(),
      expect.anything(),
    );
  }, 120_000);

  it("defers older ptax gaps once their own start budget has elapsed but still ingests the newest session under its own later deadline", async () => {
    const db = getDb();
    const ptaxFinalDates: string[] = [];
    const base = fakeFetchAnySession();
    const fetchImpl = ((input: string, init?: RequestInit) => {
      if (/bcdata\.sgs\.(1|21619)\//.test(input)) {
        ptaxFinalDates.push(new URL(input).searchParams.get("dataFinal") ?? "");
      }
      return base(input as unknown as RequestInfo, init);
    }) as unknown as typeof fetch;

    const result = await ingest(db, {
      now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
      fetchImpl,
      ptaxBudgetMs: 0,
    });

    expect(result.ok).toBe(true);
    expect(ptaxFinalDates.length).toBeGreaterThan(0);
    expect(new Set(ptaxFinalDates)).toEqual(new Set([TEST_SESSION.split("-").reverse().join("/")]));

    const ptax = result.sources.find((s) => s.source === "ptax");
    expect(ptax?.error).toBeUndefined();
    expect(ptax).toMatchObject({ skipped: false, pending: true });
    expect(ptax?.deferred).toBeGreaterThan(0);

    const ptaxRuns = await db
      .select()
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.source, "ptax"),
          gte(ingestionRuns.session, WINDOW_FLOOR),
          lte(ingestionRuns.session, TEST_SESSION),
        ),
      );
    expect(ptaxRuns.map((run) => [run.session, run.status])).toEqual([[TEST_SESSION, "succeeded"]]);
  }, 120_000);

  it("defers every session left unattempted once a source's start deadline has already elapsed, without attempting or recording them", async () => {
    const db = getDb();
    let calls = 0;
    const run = () => {
      calls += 1;
      return Promise.resolve(0);
    };

    const { outcome, okSessions } = await runSessionBoundSource(
      db,
      "iv_index",
      ["2091-01-05", "2091-01-06"],
      120_000,
      run,
      Date.now() - 1,
    );

    expect(calls).toBe(0);
    expect(okSessions).toEqual([]);
    expect(outcome).toEqual({
      source: "iv_index",
      skipped: false,
      rowCount: 0,
      pending: true,
      deferred: 2,
    });

    const runs = await db
      .select()
      .from(ingestionRuns)
      .where(
        and(
          eq(ingestionRuns.source, "iv_index"),
          inArray(ingestionRuns.session, ["2091-01-05", "2091-01-06"]),
        ),
      );
    expect(runs).toEqual([]);
  });

  it.each([
    { staleBehindSucceededRun: false, label: "with no iv_index run" },
    {
      staleBehindSucceededRun: true,
      label: "whose stale point sits behind a succeeded iv_index run (#275)",
    },
  ])(
    "backfills iv_index for an old session whose cotahist and instruments already succeeded outside the current recent window, $label",
    async ({ staleBehindSucceededRun }) => {
      const db = getDb();
      const now = new Date(`${TEST_SESSION}T22:00:00.000Z`);

      await ingest(db, { session: TEST_SESSION, now, fetchImpl: fakeFetch(TEST_SESSION) });

      const oldSessions = await db
        .select()
        .from(tradingSessions)
        .where(lte(tradingSessions.date, "2024-06-01"))
        .orderBy(asc(tradingSessions.date))
        .limit(50);
      const oldSession = oldSessions[0]?.date ?? "";
      const expiryLower = oldSessions[20]?.date ?? "";
      const expiryUpper = oldSessions[40]?.date ?? "";
      const oldSessionClose = oldSessions[0]?.close ?? new Date(0);

      const underlying = `ZBF${crypto.randomUUID().replace(/-/g, "").slice(0, 5).toUpperCase()}`;
      const tickerLower = `${underlying}CL`;
      const tickerUpper = `${underlying}CH`;

      await db.insert(ingestionRuns).values([
        {
          source: "cotahist",
          session: oldSession,
          status: "succeeded",
          startedAt: now,
          finishedAt: now,
          rowCount: 1,
        },
        {
          source: "instruments",
          session: oldSession,
          status: "succeeded",
          startedAt: now,
          finishedAt: now,
          rowCount: 1,
        },
      ]);
      await db.insert(macroPoints).values({
        series: "cdi",
        date: oldSession,
        asOf: oldSessionClose,
        annualRate: "0.00000000",
      });
      await ensureMonthlyPartition(db, "candles", oldSession);
      await db.insert(candles).values({
        ticker: underlying,
        timeframe: "1d",
        session: oldSession,
        asOf: oldSessionClose,
        open: "50",
        high: "50",
        low: "50",
        close: "50",
        tradedQuantity: 1,
      });
      await db.insert(optionSeries).values([
        {
          isin: `ISIN-${tickerLower}`,
          ticker: tickerLower,
          underlying,
          right: "call",
          strike: "50.00000000",
          expiry: expiryLower,
          style: "european",
          asOf: oldSessionClose,
        },
        {
          isin: `ISIN-${tickerUpper}`,
          ticker: tickerUpper,
          underlying,
          right: "call",
          strike: "50.00000000",
          expiry: expiryUpper,
          style: "european",
          asOf: oldSessionClose,
        },
      ]);
      await ensureMonthlyPartition(db, "option_daily_prices", oldSession);
      await db.insert(optionDailyPrices).values([
        {
          ticker: tickerLower,
          session: oldSession,
          asOf: oldSessionClose,
          right: "call",
          strike: "50.00000000",
          expiry: expiryLower,
          average: "1.500000",
          close: "1.500000",
          trades: 1,
          tradedQuantity: 100,
        },
        {
          ticker: tickerUpper,
          session: oldSession,
          asOf: oldSessionClose,
          right: "call",
          strike: "50.00000000",
          expiry: expiryUpper,
          average: "2.500000",
          close: "2.500000",
          trades: 1,
          tradedQuantity: 100,
        },
      ]);

      if (staleBehindSucceededRun) {
        await db.insert(ingestionRuns).values({
          source: "iv_index",
          session: oldSession,
          status: "succeeded",
          startedAt: now,
          finishedAt: now,
          rowCount: 1,
        });
        await db.insert(impliedVolatilityIndexPoints).values({
          underlying,
          session: oldSession,
          asOf: oldSessionClose,
          impliedVolatility: "0.99000000",
          method: "atm_30d_variance_interpolated",
          stale: true,
        });
      }

      try {
        const candidatesBefore = await succeededSessionsMissingRun(
          db,
          ["cotahist", "instruments"],
          "iv_index",
        );
        expect(candidatesBefore.includes(oldSession)).toBe(!staleBehindSucceededRun);
        expect(candidatesBefore).toEqual([...candidatesBefore].sort().reverse());

        await ingest(db, { now, fetchImpl: fakeFetchAnySession() });

        const ivIndexRuns = await db
          .select()
          .from(ingestionRuns)
          .where(and(eq(ingestionRuns.source, "iv_index"), eq(ingestionRuns.session, oldSession)));
        expect(ivIndexRuns.map((run) => run.status)).toEqual(["succeeded"]);

        const points = await ivIndexPointsInRange(db, [underlying], oldSession, oldSession);
        expect(points).toHaveLength(1);
        expect(points[0]?.stale).toBe(false);
        expect(points[0]?.impliedVolatility).not.toBe("0.99000000");
      } finally {
        await db
          .delete(ingestionRuns)
          .where(
            and(
              inArray(ingestionRuns.source, ["cotahist", "instruments", "iv_index"]),
              eq(ingestionRuns.session, oldSession),
            ),
          );
        await db.delete(macroPoints).where(eq(macroPoints.date, oldSession));
        await db.delete(candles).where(eq(candles.ticker, underlying));
        await db.delete(optionSeries).where(eq(optionSeries.underlying, underlying));
        await db
          .delete(optionDailyPrices)
          .where(inArray(optionDailyPrices.ticker, [tickerLower, tickerUpper]));
        await db
          .delete(impliedVolatilityIndexPoints)
          .where(eq(impliedVolatilityIndexPoints.underlying, underlying));
      }
    },
    120_000,
  );

  it.each([
    { ruleVersion: 2, reopened: true, label: "reopens" },
    { ruleVersion: 3, reopened: false, label: "leaves closed" },
  ])(
    "$label an iv_index session that succeeded under rule version $ruleVersion, never recomputing its points (#484)",
    async ({ ruleVersion, reopened }) => {
      const db = getDb();
      const now = new Date(`${TEST_SESSION}T22:00:00.000Z`);

      await ingest(db, { session: TEST_SESSION, now, fetchImpl: fakeFetch(TEST_SESSION) });

      const oldSessions = await db
        .select()
        .from(tradingSessions)
        .where(lte(tradingSessions.date, "2024-06-01"))
        .orderBy(asc(tradingSessions.date))
        .limit(50);
      const oldSession = oldSessions[0]?.date ?? "";
      const expiries = [oldSessions[20]?.date ?? "", oldSessions[40]?.date ?? ""];
      const oldSessionClose = oldSessions[0]?.close ?? new Date(0);
      const computedAt = new Date("2024-06-02T00:00:00.000Z");

      const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
      const kept = `ZRK${suffix}`;
      const gained = `ZRG${suffix}`;
      const chain = [kept, gained].flatMap((underlying) =>
        expiries.map((expiry, index) => ({
          underlying,
          ticker: `${underlying}C${String(index)}`,
          expiry,
          premium: index === 0 ? "1.500000" : "2.500000",
        })),
      );

      await db.insert(ingestionRuns).values(
        (["cotahist", "instruments", "iv_index"] as const).map((source) => ({
          source,
          session: oldSession,
          status: "succeeded" as const,
          startedAt: now,
          finishedAt: now,
          rowCount: 1,
          ruleVersion: source === "iv_index" ? ruleVersion : 1,
        })),
      );
      await db.insert(macroPoints).values({
        series: "cdi",
        date: oldSession,
        asOf: oldSessionClose,
        annualRate: "0.00000000",
      });
      await ensureMonthlyPartition(db, "candles", oldSession);
      await db.insert(candles).values(
        [kept, gained].map((ticker) => ({
          ticker,
          timeframe: "1d" as const,
          session: oldSession,
          asOf: oldSessionClose,
          open: "50",
          high: "50",
          low: "50",
          close: "50",
          tradedQuantity: 1,
        })),
      );
      await db.insert(optionSeries).values(
        chain.map(({ underlying, ticker, expiry }) => ({
          isin: `ISIN-${ticker}`,
          ticker,
          underlying,
          right: "call" as const,
          strike: "50.00000000",
          expiry,
          style: "european" as const,
          asOf: oldSessionClose,
        })),
      );
      await ensureMonthlyPartition(db, "option_daily_prices", oldSession);
      await db.insert(optionDailyPrices).values(
        chain.map(({ ticker, expiry, premium }) => ({
          ticker,
          session: oldSession,
          asOf: oldSessionClose,
          right: "call" as const,
          strike: "50.00000000",
          expiry,
          average: premium,
          close: premium,
          trades: 1,
          tradedQuantity: 100,
        })),
      );
      await db.insert(impliedVolatilityIndexPoints).values({
        underlying: kept,
        session: oldSession,
        asOf: oldSessionClose,
        impliedVolatility: "0.99000000",
        method: "atm_30d_variance_interpolated",
        computedAt,
      });

      try {
        await ingest(db, { now, fetchImpl: fakeFetchAnySession() });

        const points = await ivIndexPointsInRange(db, [kept, gained], oldSession, oldSession);
        expect(points.map((point) => point.underlying).sort()).toEqual(
          reopened ? [gained, kept] : [kept],
        );
        const untouched = points.find((point) => point.underlying === kept);
        expect(untouched?.impliedVolatility).toBe("0.99000000");
        expect(untouched?.computedAt).toEqual(computedAt);

        const [run] = await db
          .select()
          .from(ingestionRuns)
          .where(and(eq(ingestionRuns.source, "iv_index"), eq(ingestionRuns.session, oldSession)));
        expect(run?.status).toBe("succeeded");
        expect(run?.ruleVersion).toBe(3);
      } finally {
        await db.delete(ingestionRuns).where(eq(ingestionRuns.session, oldSession));
        await db.delete(macroPoints).where(eq(macroPoints.date, oldSession));
        await db.delete(candles).where(inArray(candles.ticker, [kept, gained]));
        await db.delete(optionSeries).where(inArray(optionSeries.underlying, [kept, gained]));
        await db.delete(optionDailyPrices).where(
          inArray(
            optionDailyPrices.ticker,
            chain.map((series) => series.ticker),
          ),
        );
        await db
          .delete(impliedVolatilityIndexPoints)
          .where(inArray(impliedVolatilityIndexPoints.underlying, [kept, gained]));
      }
    },
    120_000,
  );

  it("recomputes a reopened newest session in the newest-session slot, even with the older sessions' budget elapsed (#484)", async () => {
    const db = getDb();
    const now = new Date(`${TEST_SESSION}T22:00:00.000Z`);
    const newestIvIndexRun = and(
      eq(ingestionRuns.source, "iv_index"),
      eq(ingestionRuns.session, TEST_SESSION),
    );
    await ingest(db, { now, fetchImpl: fakeFetchAnySession() });
    await db.update(ingestionRuns).set({ ruleVersion: 2 }).where(newestIvIndexRun);

    const result = await ingest(db, {
      now,
      fetchImpl: fakeFetchAnySession(),
      ivIndexBudgetMs: 0,
    });

    const ivIndex = result.sources.find((s) => s.source === "iv_index");
    expect(ivIndex?.newestSessionComputed).toBe(true);
    const runs = await db.select().from(ingestionRuns).where(newestIvIndexRun);
    expect(runs.map((run) => [run.status, run.ruleVersion])).toEqual([["succeeded", 3]]);
  }, 120_000);

  it("two concurrent invocations for the same session never both record a failed run", async () => {
    const db = getDb();
    const fetchSpy = fakeFetch(TEST_SESSION);

    const [first, second] = await Promise.all([
      ingest(db, {
        session: TEST_SESSION,
        now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
        fetchImpl: fetchSpy,
      }),
      ingest(db, {
        session: TEST_SESSION,
        now: new Date(`${TEST_SESSION}T22:00:00.000Z`),
        fetchImpl: fetchSpy,
      }),
    ]);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    const cotahistRuns = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "cotahist"), eq(ingestionRuns.session, TEST_SESSION)));
    expect(cotahistRuns.filter((run) => run.status === "failed")).toHaveLength(0);
    expect(cotahistRuns.filter((run) => run.status === "succeeded")).toHaveLength(1);

    const [candleRow] = await db.select().from(candles).where(eq(candles.ticker, STOCK_TICKER));
    expect(candleRow?.close).toBe("1.080000");
  });
});

describe("continueIvIndexBackfill (#500)", () => {
  // Old enough to sit outside every source's recent window at `now`.
  const OLD_SESSIONS = ["2024-03-04", "2024-03-05", "2024-03-06"];
  const [OLDEST = "", MIDDLE = "", NEWEST_OLD = ""] = OLD_SESSIONS;
  const now = new Date(`${TEST_SESSION}T22:00:00.000Z`);
  const UNDERLYINGS = ["ZCB500A", "ZCB500B"];
  const OPTION_TICKERS = UNDERLYINGS.flatMap((underlying) => [`${underlying}L`, `${underlying}H`]);

  async function succeeded(
    source: "cotahist" | "instruments" | "indexes" | "iv_index",
    sessions: readonly string[],
  ): Promise<void> {
    if (sessions.length === 0) {
      return;
    }
    await getDb()
      .insert(ingestionRuns)
      .values(
        sessions.map((session) => ({
          source,
          session,
          status: "succeeded" as const,
          startedAt: now,
          finishedAt: now,
          rowCount: 1,
        })),
      );
  }

  async function ivIndexRunSessions(): Promise<string[]> {
    const runs = await getDb()
      .select()
      .from(ingestionRuns)
      .where(
        and(eq(ingestionRuns.source, "iv_index"), inArray(ingestionRuns.session, OLD_SESSIONS)),
      )
      .orderBy(asc(ingestionRuns.session));
    return runs.map((run) => run.session);
  }

  function firstPass(overrides: Partial<IngestOutcome["sources"][number]> = {}): IngestOutcome {
    return {
      session: TEST_SESSION,
      okSessions: [TEST_SESSION],
      ok: true,
      sources: [
        { source: "cotahist", skipped: false, rowCount: 10 },
        {
          source: "iv_index",
          skipped: false,
          rowCount: 5,
          pending: true,
          deferred: 3,
          newestSessionComputed: true,
          ...overrides,
        },
      ],
    };
  }

  const ivIndexOf = (outcome: IngestOutcome) =>
    outcome.sources.find((s) => s.source === "iv_index");
  const computedSessions = () => computeIvIndexForSessionMock.mock.calls.map((call) => call[1]);

  async function clear(): Promise<void> {
    const db = getDb();
    await db
      .delete(ingestionRuns)
      .where(inArray(ingestionRuns.source, ["cotahist", "instruments", "indexes", "iv_index"]));
    await db.delete(macroPoints).where(inArray(macroPoints.date, OLD_SESSIONS));
    await db.delete(candles).where(inArray(candles.ticker, UNDERLYINGS));
    await db.delete(optionSeries).where(inArray(optionSeries.underlying, UNDERLYINGS));
    await db.delete(optionDailyPrices).where(inArray(optionDailyPrices.ticker, OPTION_TICKERS));
    await db
      .delete(impliedVolatilityIndexPoints)
      .where(inArray(impliedVolatilityIndexPoints.underlying, UNDERLYINGS));
  }

  beforeEach(async () => {
    await clear();
    const db = getDb();
    for (const year of [2024, 2026]) {
      await upsertTradingSessions(db, tradingSessionsForYear(year));
    }
    await succeeded("iv_index", await gaps(db, "iv_index", now));
    await succeeded("indexes", await gaps(db, "indexes", now));
  });
  afterEach(clear);

  it("finishes the sessions the first pass deferred, newest first, and reports the total", async () => {
    const db = getDb();
    await succeeded("cotahist", OLD_SESSIONS);
    await succeeded("instruments", OLD_SESSIONS);
    computeIvIndexForSessionMock.mockResolvedValue({ rowCount: 2, pending: false });
    const deadlineAt = Date.now() + 60_000;

    const result = await continueIvIndexBackfill(db, firstPass(), { deadlineAt, now });

    expect(computedSessions()).toEqual([NEWEST_OLD, MIDDLE, OLDEST]);
    expect(computeIvIndexForSessionMock.mock.calls.map((call) => call[3])).toEqual([
      deadlineAt,
      deadlineAt,
      deadlineAt,
    ]);
    expect(await ivIndexRunSessions()).toEqual(OLD_SESSIONS);
    expect(ivIndexOf(result)).toEqual({
      source: "iv_index",
      skipped: false,
      rowCount: 11,
      newestSessionComputed: true,
    });
    expect(result.ok).toBe(true);
    expect(result.sources[0]).toEqual(firstPass().sources[0]);
  });

  it("starts no session once the deadline passes and reports how many are still deferred", async () => {
    const db = getDb();
    await succeeded("cotahist", OLD_SESSIONS);
    await succeeded("instruments", OLD_SESSIONS);
    const deadlineAt = Date.now() + 1_000;
    computeIvIndexForSessionMock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, deadlineAt - Date.now() + 50));
      return { rowCount: 2, pending: false };
    });

    const result = await continueIvIndexBackfill(db, firstPass(), { deadlineAt, now });

    expect(computedSessions()).toEqual([NEWEST_OLD]);
    expect(ivIndexOf(result)).toMatchObject({ rowCount: 7, pending: true, deferred: 2 });
  });

  it("returns the outcome untouched, without querying, when the deadline has already passed", async () => {
    const input = firstPass();

    const result = await continueIvIndexBackfill({} as never, input, {
      deadlineAt: Date.now() - 1,
      now,
    });

    expect(result).toBe(input);
    expect(computeIvIndexForSessionMock).not.toHaveBeenCalled();
  });

  it("drops the deferred count of sessions another run finished when none is left to compute", async () => {
    const result = await continueIvIndexBackfill(getDb(), firstPass(), {
      deadlineAt: Date.now() + 60_000,
      now,
    });

    expect(ivIndexOf(result)).toEqual({
      source: "iv_index",
      skipped: false,
      rowCount: 5,
      newestSessionComputed: true,
    });
    expect(computeIvIndexForSessionMock).not.toHaveBeenCalled();
  });

  it("does not count the rows of a session another run finished first", async () => {
    const db = getDb();
    await succeeded("cotahist", OLD_SESSIONS);
    await succeeded("instruments", OLD_SESSIONS);
    computeIvIndexForSessionMock
      .mockImplementationOnce(async () => {
        await succeeded("iv_index", [MIDDLE]);
        return { rowCount: 2, pending: false };
      })
      .mockResolvedValue({ rowCount: 2, pending: false });

    const result = await continueIvIndexBackfill(db, firstPass(), {
      deadlineAt: Date.now() + 60_000,
      now,
    });

    expect(computedSessions()).toEqual([NEWEST_OLD, OLDEST]);
    expect(ivIndexOf(result)?.rowCount).toBe(9);
  });

  it("leaves newestSessionComputed as it was when evaluation and radar ran", async () => {
    const db = getDb();
    await succeeded("cotahist", [OLDEST]);
    await succeeded("instruments", [OLDEST]);
    computeIvIndexForSessionMock.mockResolvedValue({ rowCount: 2, pending: false });

    const result = await continueIvIndexBackfill(
      db,
      { ...firstPass({ newestSessionComputed: false }), session: OLDEST },
      { deadlineAt: Date.now() + 60_000, now },
    );

    expect(await ivIndexRunSessions()).toEqual([OLDEST]);
    expect(ivIndexOf(result)?.newestSessionComputed).toBe(false);
  });

  it("gives up on the source lock at the deadline, leaving the session pending with no run row", async () => {
    const db = getDb();
    await succeeded("cotahist", OLD_SESSIONS);
    await succeeded("instruments", OLD_SESSIONS);
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked = (): void => {};
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = withSourceLock(db, "iv_index", async () => {
      locked();
      await released;
    });
    await lockTaken;
    const giveUpOnTheTest = setTimeout(release, 8_000);
    const startedAt = Date.now();

    const result = await continueIvIndexBackfill(db, firstPass(), {
      deadlineAt: startedAt + 1_500,
      now,
    });
    const elapsed = Date.now() - startedAt;
    clearTimeout(giveUpOnTheTest);
    release();
    await holder;

    expect(elapsed).toBeLessThan(5_000);
    expect(computeIvIndexForSessionMock).not.toHaveBeenCalled();
    expect(ivIndexOf(result)).toMatchObject({ rowCount: 5, pending: true, deferred: 2 });
    expect(ivIndexOf(result)?.error).toBeUndefined();
    expect(await ivIndexRunSessions()).toEqual([]);
  });

  it("gives no iv_index run to a session without instruments", async () => {
    const db = getDb();
    await succeeded("cotahist", [OLDEST]);

    await continueIvIndexBackfill(db, firstPass(), { deadlineAt: Date.now() + 60_000, now });

    expect(computeIvIndexForSessionMock).not.toHaveBeenCalled();
    expect(await ivIndexRunSessions()).toEqual([]);
  });

  it("gives no iv_index run to a session whose CDI is not visible", async () => {
    const db = getDb();
    await succeeded("cotahist", [MIDDLE]);
    await succeeded("instruments", [MIDDLE]);

    const result = await continueIvIndexBackfill(db, firstPass(), {
      deadlineAt: Date.now() + 60_000,
      now,
    });

    expect(computedSessions()).toEqual([MIDDLE]);
    expect(await ivIndexRunSessions()).toEqual([]);
    expect(ivIndexOf(result)).toMatchObject({ rowCount: 5, pending: true });
  });

  it("still reports the rows and errors of the pass when the bookkeeping after it fails", async () => {
    const db = getDb();
    await succeeded("cotahist", OLD_SESSIONS);
    await succeeded("instruments", OLD_SESSIONS);
    let broken = false;
    const failing = new Proxy(db, {
      get(target, property, receiver): unknown {
        if (broken && property === "select") {
          return () => {
            throw new Error("bookkeeping down");
          };
        }
        return Reflect.get(target, property, receiver);
      },
    });
    computeIvIndexForSessionMock
      .mockRejectedValueOnce(new Error("iv index exploded"))
      .mockRejectedValueOnce(new Error("iv index exploded"))
      .mockImplementationOnce(() => {
        broken = true;
        return Promise.resolve({ rowCount: 2, pending: false });
      });

    const result = await continueIvIndexBackfill(
      failing,
      firstPass({ error: "iv index exploded" }),
      { deadlineAt: Date.now() + 60_000, now },
    );

    expect(ivIndexOf(result)).toMatchObject({
      rowCount: 7,
      error: "iv index exploded; bookkeeping down",
    });
  });

  it("leaves a session whose indexes is outstanding, which stays pending", async () => {
    const db = getDb();
    await succeeded("cotahist", [OLDEST, TEST_SESSION]);
    await succeeded("instruments", [OLDEST, TEST_SESSION]);
    for (const source of ["indexes", "iv_index"] as const) {
      await db
        .delete(ingestionRuns)
        .where(and(eq(ingestionRuns.source, source), eq(ingestionRuns.session, TEST_SESSION)));
    }
    computeIvIndexForSessionMock.mockResolvedValue({ rowCount: 2, pending: false });

    const result = await continueIvIndexBackfill(db, firstPass({ newestSessionComputed: false }), {
      deadlineAt: Date.now() + 60_000,
      now,
    });

    expect(computedSessions()).toEqual([OLDEST]);
    expect(ivIndexOf(result)).toMatchObject({ pending: true, newestSessionComputed: false });
    expect(ivIndexOf(result)?.deferred).toBeUndefined();
  });

  it("keeps the errors of both passes and carries on past a failing session", async () => {
    const db = getDb();
    await succeeded("cotahist", OLD_SESSIONS);
    await succeeded("instruments", OLD_SESSIONS);
    computeIvIndexForSessionMock
      .mockRejectedValueOnce(new Error("iv index exploded"))
      .mockResolvedValue({ rowCount: 2, pending: false });

    const result = await continueIvIndexBackfill(db, firstPass({ error: "first pass boom" }), {
      deadlineAt: Date.now() + 60_000,
      now,
    });

    expect(computedSessions()).toEqual([NEWEST_OLD, MIDDLE, OLDEST]);
    expect(ivIndexOf(result)).toMatchObject({
      rowCount: 9,
      pending: true,
      error: "first pass boom; iv index exploded",
    });
    expect(result.ok).toBe(true);
  });

  it("reports on iv_index, instead of rejecting, a failure to list the sessions", async () => {
    const result = await continueIvIndexBackfill({} as never, firstPass(), {
      deadlineAt: Date.now() + 60_000,
      now,
    });

    expect(ivIndexOf(result)).toMatchObject({ rowCount: 5, deferred: 3 });
    expect(ivIndexOf(result)?.error).toEqual(expect.any(String));
    expect(result.ok).toBe(true);
  });

  it("completes a partly computed session without rewriting its stored point", async () => {
    const db = getDb();
    const [calendar] = await db
      .select()
      .from(tradingSessions)
      .where(eq(tradingSessions.date, OLDEST));
    const close = calendar?.close ?? new Date(0);
    const expiries = ["2024-03-22", "2024-04-19"] as const;
    const chain = UNDERLYINGS.flatMap((underlying) =>
      expiries.map((expiry, index) => ({
        underlying,
        ticker: `${underlying}${index === 0 ? "L" : "H"}`,
        expiry,
        premium: index === 0 ? "1.500000" : "2.500000",
      })),
    );
    await succeeded("cotahist", [OLDEST]);
    await succeeded("instruments", [OLDEST]);
    await db
      .insert(macroPoints)
      .values({ series: "cdi", date: OLDEST, asOf: close, annualRate: "0.00000000" });
    await ensureMonthlyPartition(db, "candles", OLDEST);
    await db.insert(candles).values(
      UNDERLYINGS.map((ticker) => ({
        ticker,
        timeframe: "1d" as const,
        session: OLDEST,
        asOf: close,
        open: "50",
        high: "50",
        low: "50",
        close: "50",
        tradedQuantity: 1,
      })),
    );
    await db.insert(optionSeries).values(
      chain.map(({ underlying, ticker, expiry }) => ({
        isin: `ISIN-${ticker}`,
        ticker,
        underlying,
        right: "call" as const,
        strike: "50.00000000",
        expiry,
        style: "european" as const,
        asOf: close,
      })),
    );
    await ensureMonthlyPartition(db, "option_daily_prices", OLDEST);
    await db.insert(optionDailyPrices).values(
      chain.map(({ ticker, expiry, premium }) => ({
        ticker,
        session: OLDEST,
        asOf: close,
        right: "call" as const,
        strike: "50.00000000",
        expiry,
        average: premium,
        close: premium,
        trades: 1,
        tradedQuantity: 100,
      })),
    );
    const [kept = "", gained = ""] = UNDERLYINGS;
    const computedAt = new Date("2024-03-05T00:00:00.000Z");
    await db.insert(impliedVolatilityIndexPoints).values({
      underlying: kept,
      session: OLDEST,
      asOf: close,
      impliedVolatility: "0.99000000",
      method: "atm_30d_variance_interpolated",
      computedAt,
    });

    const result = await continueIvIndexBackfill(db, firstPass(), {
      deadlineAt: Date.now() + 60_000,
      now,
    });

    expect(ivIndexOf(result)?.rowCount).toBe(6);
    const points = await ivIndexPointsInRange(db, UNDERLYINGS, OLDEST, OLDEST);
    expect(points).toHaveLength(2);
    expect(points.find((p) => p.underlying === kept)).toMatchObject({
      impliedVolatility: "0.99000000",
      computedAt,
    });
    expect(points.find((p) => p.underlying === gained)).toBeDefined();
    expect(await ivIndexRunSessions()).toEqual([OLDEST]);
  });
});

describe("runSource against a real database failure", () => {
  const FAILING_SESSION = "2026-06-19";

  afterEach(async () => {
    const db = getDb();
    await db
      .delete(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "cotahist"), eq(ingestionRuns.session, FAILING_SESSION)));
  });

  it("stores no SQL statement or bound params in ingestion_runs.error for a failing write", async () => {
    const db = getDb();

    const outcome = await runSource(db, "cotahist", FAILING_SESSION, 300_000, async () => {
      await db.execute(sql`select 1 / 0`);
      return 0;
    });

    // Pins the real driver's cause-chain depth: db.execute's own division-by-zero
    // failure surfaces as a DrizzleQueryError whose cause is the Postgres error
    // (SQLSTATE 22012), not merely "some error" that happens not to leak.
    expect(outcome.error).toBe("22012");
    expect(outcome.error).not.toContain("Failed query");
    expect(outcome.error).not.toContain("params:");
    expect(outcome.error).not.toContain("select 1 / 0");

    const [failedRun] = await db
      .select()
      .from(ingestionRuns)
      .where(and(eq(ingestionRuns.source, "cotahist"), eq(ingestionRuns.session, FAILING_SESSION)));
    expect(failedRun?.status).toBe("failed");
    expect(failedRun?.error).toBe(outcome.error);
    expect(failedRun?.error).not.toContain("Failed query");
    expect(failedRun?.error).not.toContain("params:");
  });
});
