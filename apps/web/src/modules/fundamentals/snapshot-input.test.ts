import { describe, expect, it } from "vitest";

import type { CompanyStatement, ListedShare } from "@/modules/market-data";

import { companyUniverse, engineStatement } from "./snapshot-input";

function stored(overrides: Partial<CompanyStatement> = {}): CompanyStatement {
  return {
    cnpj: "11111111000111",
    form: "itr",
    periodEnd: "2026-09-30",
    version: 1,
    deliveredOn: "2026-11-12",
    companyName: "ACME S.A.",
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart: "2026-01-01",
    quarterStart: "2026-07-01",
    revenueQuarter: "5000",
    ebitQuarter: "1200",
    netIncomeQuarter: "700",
    revenueYearToDate: "15000",
    ebitYearToDate: "3600",
    netIncomeYearToDate: "2100",
    totalAssets: "100000",
    currentAssets: "30000",
    cash: "4000",
    shortTermInvestments: "1000",
    propertyPlantEquipment: "40000",
    currentLiabilities: "20000",
    shortTermDebt: "5000",
    longTermDebt: "15000",
    equity: "50000",
    equityMethodIncomeQuarter: "-100",
    equityMethodIncomeYearToDate: "200",
    nonControllingInterest: "3000",
    longTermReceivables: "2000",
    longTermInventories: "0",
    longTermBiologicalAssets: "0",
    investmentProperty: "500",
    intangibles: "9000",
    goodwill: "6000",
    sharesOn: "1000",
    sharesPn: "0",
    shareCountScale: "unit",
    filedOnCapital: "1000",
    filedPnCapital: "0",
    filedOnTreasury: "10",
    filedPnTreasury: "0",
    documentUrl:
      "https://www.rad.cvm.gov.br/ENET/frmExibirArquivoIPEExterno.aspx?NumeroProtocoloEntrega=1",
    ...overrides,
  };
}

describe("engineStatement", () => {
  it("maps a stored quarterly statement line by line, visible from the end of its delivery day", () => {
    expect(engineStatement(stored())).toEqual({
      company: "11111111000111",
      form: "quarterly",
      periodEnd: "2026-09-30",
      version: 1,
      asOf: "2026-11-13T03:00:00.000Z",
      basis: "consolidated",
      chart: "standard",
      fiscalYearStart: "2026-01-01",
      quarterStart: "2026-07-01",
      quarter: { ebit: "1200", equityMethodIncome: "-100" },
      yearToDate: { ebit: "3600", equityMethodIncome: "200" },
      balance: {
        totalAssets: "100000",
        currentAssets: "30000",
        cash: "4000",
        shortTermInvestments: "1000",
        longTermReceivables: "2000",
        longTermInventories: "0",
        longTermBiologicalAssets: "0",
        investmentProperty: "500",
        propertyPlantEquipment: "40000",
        intangibles: "9000",
        goodwill: "6000",
        currentLiabilities: "20000",
        shortTermDebt: "5000",
        longTermDebt: "15000",
        nonControllingInterest: "3000",
      },
      filedCapital: { on: { capital: 1000, treasury: 10 }, pn: { capital: 0, treasury: 0 } },
    });
  });

  it("maps an annual statement without quarter lines, across a month end", () => {
    const annual = engineStatement(
      stored({ form: "dfp", periodEnd: "2025-12-31", deliveredOn: "2026-02-28" }),
    );
    expect(annual.form).toBe("annual");
    expect(annual.quarter).toBeNull();
    expect(annual.asOf).toBe("2026-03-01T03:00:00.000Z");
  });

  it("keeps an individual statement's missing goodwill and non-controlling interest missing", () => {
    const individual = engineStatement(
      stored({ basis: "individual", goodwill: null, nonControllingInterest: null }),
    );
    expect(individual.basis).toBe("individual");
    expect(individual.balance.goodwill).toBeNull();
    expect(individual.balance.nonControllingInterest).toBeNull();
  });

  it("has no filed capital when the capital table is absent or a count is not a safe integer", () => {
    const absent = stored({
      filedOnCapital: null,
      filedPnCapital: null,
      filedOnTreasury: null,
      filedPnTreasury: null,
    });
    expect(engineStatement(absent).filedCapital).toBeNull();
    expect(
      engineStatement(stored({ filedPnCapital: "90071992547409930" })).filedCapital,
    ).toBeNull();
  });

  it("stands the period end in for a missing fiscal year start", () => {
    const noIncome = engineStatement(
      stored({ fiscalYearStart: null, quarterStart: null, ebitQuarter: null }),
    );
    expect(noIncome.fiscalYearStart).toBe("2026-09-30");
    expect(noIncome.quarter).toEqual({ ebit: null, equityMethodIncome: "-100" });
  });
});

function share(ticker: string, session = "2026-11-12", shares = "1000"): ListedShare {
  const suffix = ticker.slice(4);
  const shareClass = suffix === "3" ? "on" : suffix === "11" ? "unit" : "pn";
  return { ticker, shareClass, shares, session };
}

const sector = (cnpj: string, value: "financial" | "utility" | "other") => ({
  cnpj,
  activity: null,
  sector: value,
  referenceDate: "2026-01-01",
});

describe("companyUniverse", () => {
  it("lists every registry share whose root matches one of the company's FCA tickers", () => {
    const { companies, shareCounts } = companyUniverse({
      companyTickers: [{ ticker: "KLBN11", cnpj: "A" }],
      sectors: [sector("A", "other")],
      listedShares: [share("KLBN3", "2026-11-12", "2000"), share("KLBN4"), share("KLBN11")],
    });
    expect(companies).toEqual([
      {
        company: "A",
        sector: "other",
        tickers: [
          { ticker: "KLBN11", shareClass: "unit" },
          { ticker: "KLBN3", shareClass: "on" },
          { ticker: "KLBN4", shareClass: "pn" },
        ],
      },
    ]);
    expect(shareCounts).toEqual([
      { ticker: "KLBN11", shares: 1000, session: "2026-11-12", asOf: "2026-11-12T03:00:00.000Z" },
      { ticker: "KLBN3", shares: 2000, session: "2026-11-12", asOf: "2026-11-12T03:00:00.000Z" },
      { ticker: "KLBN4", shares: 1000, session: "2026-11-12", asOf: "2026-11-12T03:00:00.000Z" },
    ]);
  });

  it("ignores a root two companies claim, for both of them", () => {
    const { companies, shareCounts } = companyUniverse({
      companyTickers: [
        { ticker: "ABCD3", cnpj: "A" },
        { ticker: "ABCD4", cnpj: "B" },
        { ticker: "EFGH3", cnpj: "B" },
      ],
      sectors: [],
      listedShares: [share("ABCD3"), share("ABCD4"), share("EFGH3")],
    });
    expect(companies.map((c) => [c.company, c.tickers.map((t) => t.ticker)])).toEqual([
      ["A", []],
      ["B", ["EFGH3"]],
    ]);
    expect(shareCounts.map((count) => count.ticker)).toEqual(["EFGH3"]);
  });

  it("keeps only shares within ten days of the registry's newest session", () => {
    const { companies } = companyUniverse({
      companyTickers: [{ ticker: "ABCD3", cnpj: "A" }],
      sectors: [],
      listedShares: [
        share("ABCD3", "2026-11-12"),
        share("ABCD4", "2026-11-02"),
        share("ABCD5", "2026-11-01"),
        share("WXYZ3", "2026-11-12"),
      ],
    });
    expect(companies[0]?.tickers.map((t) => t.ticker)).toEqual(["ABCD3", "ABCD4"]);
  });

  it("lists a company with no registry share, its sector defaulting to other", () => {
    const { companies, shareCounts } = companyUniverse({
      companyTickers: [
        { ticker: "BBAS3", cnpj: "BB" },
        { ticker: "NOPE3", cnpj: "N" },
      ],
      sectors: [sector("BB", "financial")],
      listedShares: [share("BBAS3")],
    });
    expect(companies).toEqual([
      { company: "BB", sector: "financial", tickers: [{ ticker: "BBAS3", shareClass: "on" }] },
      { company: "N", sector: "other", tickers: [] },
    ]);
    expect(shareCounts).toHaveLength(1);
  });

  it("lists a company once whatever the number of its FCA tickers sharing a root", () => {
    const { companies } = companyUniverse({
      companyTickers: [
        { ticker: "PETR3", cnpj: "P" },
        { ticker: "PETR4", cnpj: "P" },
      ],
      sectors: [],
      listedShares: [share("PETR3"), share("PETR4")],
    });
    expect(companies).toHaveLength(1);
    expect(companies[0]?.tickers).toHaveLength(2);
  });

  it("is empty-handed when the registry is empty", () => {
    const { companies, shareCounts } = companyUniverse({
      companyTickers: [{ ticker: "ABCD3", cnpj: "A" }],
      sectors: [],
      listedShares: [],
    });
    expect(companies).toEqual([{ company: "A", sector: "other", tickers: [] }]);
    expect(shareCounts).toEqual([]);
  });
});
