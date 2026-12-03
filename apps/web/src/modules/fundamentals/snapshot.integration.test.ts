import { companyFundamentalsSchema, decimalStringSchema } from "@fetha/contracts";
import { asc, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { insertCompanyStatements } from "@/modules/market-data/repositories/company-statement-repository";
import { upsertListedShares } from "@/modules/market-data/repositories/listed-share-repository";
import {
  candles,
  companySectors,
  companyStatements,
  companyTickers,
  corporateActionFactors,
  listedShares,
  tradingSessions,
} from "@/modules/market-data/schema";
import type { CompanyStatement } from "@/modules/market-data";

import { companyFundamentals } from "./schema";
import { computeFundamentalsSnapshot } from "./snapshot";
import { replaceCompanyFundamentals } from "./snapshot-repository";

const ACME = "11111111000111";
const SHELL = "22222222000122";
const ACME_TICKER = "ZQAC3";
const SHELL_TICKER = "ZQBB3";
const BEFORE = "2031-03-13";
const SESSION = "2031-03-14";
const NEXT = "2031-03-17";
const SESSIONS = [BEFORE, SESSION, NEXT];
const DOCUMENT_V1 =
  "https://www.rad.cvm.gov.br/ENET/frmExibirArquivoIPEExterno.aspx?NumeroProtocoloEntrega=1";
const DOCUMENT_V2 =
  "https://www.rad.cvm.gov.br/ENET/frmExibirArquivoIPEExterno.aspx?NumeroProtocoloEntrega=2";

const closeOf = (session: string) => `${session}T21:00:00.000Z`;
const PRICE = decimalStringSchema.parse("10");

// EBIT 2,000,000 - 200,000 = 1,800,000; at R$ 10 x 1,000,000 shares the market cap is
// 10,000,000, the enterprise value 10,000,000 + 1,000,000 + 4,000,000 + 500,000 - 1,000,000 -
// 500,000 = 14,000,000, and the capital employed (5,000,000 - 1,000,000 - 500,000) -
// (3,000,000 - 1,000,000) + 8,000,000 + (1,500,000 - 500,000) = 10,500,000.
function acmeAnnual(overrides: Partial<CompanyStatement> = {}): CompanyStatement {
  return {
    cnpj: ACME,
    form: "dfp",
    periodEnd: "2030-12-31",
    version: 1,
    deliveredOn: BEFORE,
    companyName: "ACME S.A.",
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart: "2030-01-01",
    quarterStart: null,
    revenueQuarter: null,
    ebitQuarter: null,
    netIncomeQuarter: null,
    revenueYearToDate: "9000000",
    ebitYearToDate: "2000000",
    netIncomeYearToDate: "1200000",
    totalAssets: "20000000",
    currentAssets: "5000000",
    cash: "1000000",
    shortTermInvestments: "500000",
    propertyPlantEquipment: "8000000",
    currentLiabilities: "3000000",
    shortTermDebt: "1000000",
    longTermDebt: "4000000",
    equity: "9000000",
    equityMethodIncomeQuarter: null,
    equityMethodIncomeYearToDate: "200000",
    nonControllingInterest: "500000",
    longTermReceivables: "0",
    longTermInventories: "0",
    longTermBiologicalAssets: "0",
    investmentProperty: "0",
    intangibles: "1500000",
    goodwill: "500000",
    sharesOn: "1000000",
    sharesPn: "0",
    shareCountScale: "unit",
    filedOnCapital: "1000000",
    filedPnCapital: "0",
    filedOnTreasury: "0",
    filedPnTreasury: "0",
    documentUrl: DOCUMENT_V1,
    ...overrides,
  };
}

const ACME_RESTATED = acmeAnnual({
  version: 2,
  deliveredOn: SESSION,
  companyName: "ACME RENOMEADA S.A.",
  ebitYearToDate: "3200000",
  documentUrl: DOCUMENT_V2,
});

async function cleanup(): Promise<void> {
  const db = getDb();
  await db.delete(companyFundamentals);
  await db.delete(companyTickers);
  await db.delete(companySectors);
  await db.delete(listedShares);
  await db.delete(companyStatements);
  await db.delete(candles).where(inArray(candles.ticker, [ACME_TICKER, SHELL_TICKER]));
  await db
    .delete(corporateActionFactors)
    .where(inArray(corporateActionFactors.ticker, [ACME_TICKER, SHELL_TICKER]));
  await db.delete(tradingSessions).where(inArray(tradingSessions.date, SESSIONS));
}

async function seedUniverse(): Promise<void> {
  const db = getDb();
  await db.insert(tradingSessions).values(
    SESSIONS.map((date) => ({
      date,
      open: new Date(`${date}T13:00:00.000Z`),
      close: new Date(closeOf(date)),
    })),
  );
  for (const session of SESSIONS) {
    await upsertDailyCandles(db, session, new Date(closeOf(session)), [
      {
        kind: "stock",
        session,
        ticker: ACME_TICKER,
        open: PRICE,
        high: PRICE,
        low: PRICE,
        average: PRICE,
        close: PRICE,
        trades: 10,
        tradedQuantity: 4200,
      },
    ]);
  }
  await db.insert(companyTickers).values([
    { ticker: ACME_TICKER, cnpj: ACME, referenceDate: "2031-01-01" },
    { ticker: SHELL_TICKER, cnpj: SHELL, referenceDate: "2031-01-01" },
  ]);
  await db.insert(companySectors).values({
    cnpj: ACME,
    activity: "Máquinas, Equipamentos, Veículos e Peças",
    sector: "other",
    referenceDate: "2031-01-01",
  });
  await upsertListedShares(db, [
    { ticker: ACME_TICKER, shareClass: "on", shares: "1000000", session: "2031-03-10" },
  ]);
  await insertCompanyStatements(db, [acmeAnnual(), ACME_RESTATED]);
}

async function storedRows() {
  return getDb().select().from(companyFundamentals).orderBy(asc(companyFundamentals.cnpj));
}

beforeEach(cleanup);
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup();
});

describe("computeFundamentalsSnapshot", () => {
  it("stores one reading per company at the session's close, with hand-checked figures", async () => {
    await seedUniverse();

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: SESSION });

    expect(outcome).toEqual({
      session: SESSION,
      status: "ok",
      companies: 2,
      computed: 1,
      error: null,
    });
    const [acme, shell] = await storedRows();
    expect(acme).toMatchObject({
      cnpj: ACME,
      session: SESSION,
      companyName: "ACME S.A.",
      tickers: [ACME_TICKER],
      documentUrl: DOCUMENT_V1,
    });
    const reading = companyFundamentalsSchema.parse(acme?.reading);
    expect(reading).toEqual({
      company: ACME,
      sector: "other",
      status: "computed",
      ticker: ACME_TICKER,
      statement: {
        form: "annual",
        periodEnd: "2030-12-31",
        version: 1,
        basis: "consolidated",
        asOf: "2031-03-14T03:00:00.000Z",
      },
      ebit: 180_000_000,
      marketCap: 1_000_000_000,
      enterpriseValue: 1_400_000_000,
      capitalEmployed: 1_050_000_000,
      earningsYield: "0.128571",
      returnOnCapital: "0.171429",
      evToEbit: "7.777778",
      // R$ 10 x 4,200 on the two sessions closed by the reading, over 42 sessions.
      averageDailyTradedValue: 200_000,
      flags: [],
    });
    expect(shell).toMatchObject({
      cnpj: SHELL,
      session: SESSION,
      companyName: null,
      tickers: [],
      documentUrl: null,
    });
    expect(companyFundamentalsSchema.parse(shell?.reading)).toMatchObject({
      status: "no_statement",
      ticker: null,
      statement: null,
    });
  });

  it("reads a statement delivered on the session only from the next session on", async () => {
    await seedUniverse();

    await computeFundamentalsSnapshot(getDb(), { session: SESSION });
    const [onSession] = await storedRows();
    await computeFundamentalsSnapshot(getDb(), { session: NEXT });
    const [nextSession] = await storedRows();

    expect(companyFundamentalsSchema.parse(onSession?.reading).statement?.version).toBe(1);
    const restated = companyFundamentalsSchema.parse(nextSession?.reading);
    expect(restated.statement?.version).toBe(2);
    expect(restated.ebit).toBe(300_000_000);
    expect(nextSession).toMatchObject({
      session: NEXT,
      companyName: "ACME RENOMEADA S.A.",
      documentUrl: DOCUMENT_V2,
    });
  });

  it("replaces the whole table, so a company that left the universe disappears", async () => {
    await seedUniverse();
    await computeFundamentalsSnapshot(getDb(), { session: SESSION });
    await getDb()
      .delete(companyTickers)
      .where(inArray(companyTickers.cnpj, [SHELL]));

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: NEXT });

    expect(outcome).toMatchObject({ status: "ok", companies: 1, computed: 1 });
    expect((await storedRows()).map((row) => [row.cnpj, row.session])).toEqual([[ACME, NEXT]]);
  });

  it("voids a registry count once a corporate action goes ex after it", async () => {
    await seedUniverse();
    await getDb()
      .insert(corporateActionFactors)
      .values({
        ticker: ACME_TICKER,
        exDate: BEFORE,
        asOf: new Date(`${BEFORE}T13:00:00.000Z`),
        factor: "0.50000000",
      });

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: SESSION });

    expect(outcome.computed).toBe(0);
    const [acme] = await storedRows();
    expect(companyFundamentalsSchema.parse(acme?.reading).status).toBe("no_share_count");
  });

  it("leaves the stored snapshot in place and reports the engine's refusal", async () => {
    await seedUniverse();
    await computeFundamentalsSnapshot(getDb(), { session: SESSION });
    const before = await storedRows();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await upsertDailyCandles(getDb(), NEXT, new Date(closeOf(NEXT)), [
      {
        kind: "stock",
        session: NEXT,
        ticker: ACME_TICKER,
        open: PRICE,
        high: PRICE,
        low: PRICE,
        average: PRICE,
        close: decimalStringSchema.parse("0"),
        trades: 1,
        tradedQuantity: 1,
      },
    ]);

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: NEXT });

    expect(outcome).toEqual({
      session: NEXT,
      status: "failed",
      companies: 0,
      computed: 0,
      error: "invalid_input",
    });
    expect(error).toHaveBeenCalledWith(
      "fundamentals snapshot refused by the engine",
      expect.objectContaining({ code: "invalid_input" }),
    );
    expect(await storedRows()).toEqual(before);
  });

  it("reports a session the calendar does not hold and writes nothing", async () => {
    const outcome = await computeFundamentalsSnapshot(getDb(), { session: "2031-03-15" });

    expect(outcome).toMatchObject({ status: "failed", error: "missing_session" });
    expect(await storedRows()).toEqual([]);
  });

  it("does not start once the deadline has passed", async () => {
    await seedUniverse();

    const outcome = await computeFundamentalsSnapshot(getDb(), {
      session: SESSION,
      deadlineAt: 1_000,
      now: () => 1_000,
    });

    expect(outcome).toEqual({
      session: SESSION,
      status: "deadline",
      companies: 0,
      computed: 0,
      error: null,
    });
    expect(await storedRows()).toEqual([]);
  });

  it("keeps a newer stored snapshot when run on a past session", async () => {
    await seedUniverse();
    await computeFundamentalsSnapshot(getDb(), { session: NEXT });
    const before = await storedRows();

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: SESSION });

    expect(outcome).toEqual({
      session: SESSION,
      status: "superseded",
      companies: 0,
      computed: 0,
      error: null,
    });
    expect(await storedRows()).toEqual(before);
  });

  it("does nothing when its session is older than the registry's newest count", async () => {
    await seedUniverse();
    await computeFundamentalsSnapshot(getDb(), { session: SESSION });
    const before = await storedRows();
    await upsertListedShares(getDb(), [
      { ticker: "ZQAC4", shareClass: "pn", shares: "500", session: "2031-03-15" },
    ]);

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: SESSION });

    expect(outcome).toMatchObject({ session: SESSION, status: "superseded", error: null });
    expect(await storedRows()).toEqual(before);
  });

  it("recomputes the session it already holds", async () => {
    await seedUniverse();
    await computeFundamentalsSnapshot(getDb(), { session: SESSION });
    await getDb()
      .delete(companyTickers)
      .where(inArray(companyTickers.cnpj, [SHELL]));

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: SESSION });

    expect(outcome).toMatchObject({ status: "ok", companies: 1 });
    expect((await storedRows()).map((row) => [row.cnpj, row.session])).toEqual([[ACME, SESSION]]);
  });

  it("keeps the stored rows and fails when the reading has no company", async () => {
    await seedUniverse();
    await computeFundamentalsSnapshot(getDb(), { session: SESSION });
    const before = await storedRows();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await getDb().delete(companyTickers);

    const outcome = await computeFundamentalsSnapshot(getDb(), { session: NEXT });

    expect(outcome).toEqual({
      session: NEXT,
      status: "failed",
      companies: 0,
      computed: 0,
      error: "empty_universe",
    });
    expect(await storedRows()).toEqual(before);
  });
});

describe("replaceCompanyFundamentals", () => {
  async function readingRow(session: string) {
    await seedUniverse();
    await computeFundamentalsSnapshot(getDb(), { session });
    const [row] = await storedRows();
    if (!row) throw new Error("no stored row");
    return {
      cnpj: row.cnpj,
      session: row.session,
      companyName: row.companyName,
      tickers: row.tickers,
      reading: companyFundamentalsSchema.parse(row.reading) as never,
      documentUrl: row.documentUrl,
    };
  }

  it("never replaces a snapshot from a newer session, whoever checked before", async () => {
    const row = await readingRow(NEXT);
    const before = await storedRows();

    const written = await replaceCompanyFundamentals(getDb(), SESSION, [
      { ...row, session: SESSION },
    ]);

    expect(written).toBe("superseded");
    expect(await storedRows()).toEqual(before);
  });

  it("serializes two concurrent replacements of the same session", async () => {
    const row = await readingRow(SESSION);

    const written = await Promise.all([
      replaceCompanyFundamentals(getDb(), SESSION, [row]),
      replaceCompanyFundamentals(getDb(), SESSION, [row]),
      replaceCompanyFundamentals(getDb(), SESSION, [row]),
    ]);

    expect(written).toEqual(["replaced", "replaced", "replaced"]);
    expect((await storedRows()).map((stored) => stored.cnpj)).toEqual([ACME]);
  });
});
