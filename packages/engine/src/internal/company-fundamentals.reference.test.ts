import { describe, expect, it } from "vitest";
import type { CompanyFundamentals, CompanyFundamentalsReading } from "../api";
import { companyFundamentalsThresholds, ENGINE_VERSION } from "../api";
import { engine } from "../engine";
import {
  annualStatement,
  balance,
  candle,
  deliveredOn,
  filed,
  income,
  listing,
  marketView,
  quarterlyStatement,
  READING_AT,
  shareCount,
} from "../test/company-fundamentals-fixture";
import { centavos, decimalString } from "../test/support";

const ALFA = "11111111000101";
const BETA = "22222222000102";
const GAMA = "33333333000103";
const DELTA = "44444444000104";
const EPSILON = "55555555000105";

// Five synthetic companies read at the close of 2026-12-02. The liquidity window is the 42
// sessions 2026-10-22 to 2026-12-02 (the calendar starts 2026-10-19). Every count was registered
// on 2026-11-12, 20 days before the reading. Amounts are exact reais.
const companies = [
  listing(EPSILON, [["EPSI3", "on"]]),
  listing(ALFA, [["ALFA3", "on"]]),
  listing(DELTA, [["DELT3", "on"]]),
  listing(GAMA, [
    ["GAMA11", "unit"],
    ["GAMA3", "on"],
    ["GAMA4", "pn"],
  ]),
  listing(BETA, [
    ["BETA3", "on"],
    ["BETA4", "pn"],
  ]),
];

const statements = [
  // Alfa, calendar fiscal year, consolidated. Trailing EBIT at 2026-09-30, each quarter's 3.05
  // minus its 3.04.06:
  //   Q3 2026 360 - 10 = 350; Q2 2026 340 - 40 = 300; Q1 2026 320 - 30 = 290;
  //   Q4 2025 = year (1300 - 90 = 1210) - nine months (900 - 60 = 840) = 370.
  //   1310.
  quarterlyStatement(ALFA, "2025-09-30", "2025-07-01", income("300", "20"), income("900", "60")),
  annualStatement(ALFA, {
    periodEnd: "2025-12-31",
    fiscalYearStart: "2025-01-01",
    asOf: deliveredOn("2026-03-20"),
    yearToDate: income("1300", "90"),
  }),
  quarterlyStatement(ALFA, "2026-03-31", "2026-01-01", income("320", "30"), income("320", "30")),
  quarterlyStatement(ALFA, "2026-06-30", "2026-04-01", income("340", "40"), income("660", "70")),
  quarterlyStatement(ALFA, "2026-09-30", "2026-07-01", income("360", "10"), income("1020", "80"), {
    balance: balance({
      totalAssets: "20000",
      currentAssets: "5000",
      cash: "1000",
      shortTermInvestments: "500",
      currentLiabilities: "3000",
      shortTermDebt: "800",
      longTermDebt: "2000",
      nonControllingInterest: "700",
      longTermReceivables: "100",
      propertyPlantEquipment: "4000",
      intangibles: "1500",
      goodwill: "500",
    }),
    filedCapital: filed([1000, 0], [0, 0]),
  }),

  // Beta, fiscal year July to June, newest statement the annual one (364 days, a full year):
  // EBIT 2000 - 200 = 1800. The older quarterly statement is not read.
  quarterlyStatement(BETA, "2026-03-31", "2026-01-01", income("999"), income("1500"), {
    fiscalYearStart: "2025-07-01",
  }),
  annualStatement(BETA, {
    yearToDate: income("2000", "200"),
    balance: balance({
      totalAssets: "30000",
      currentAssets: "6000",
      cash: "2000",
      currentLiabilities: "2500",
      shortTermDebt: "500",
      longTermDebt: "3000",
      propertyPlantEquipment: "5000",
    }),
    filedCapital: filed([600, 0], [1200, 120]),
  }),

  // Gama, individual statement: no non-controlling interest line, none needed.
  annualStatement(GAMA, {
    basis: "individual",
    yearToDate: income("900"),
    balance: balance({
      totalAssets: "10000",
      currentAssets: "2000",
      cash: "300",
      shortTermInvestments: "200",
      currentLiabilities: "1000",
      shortTermDebt: "100",
      longTermDebt: "400",
      nonControllingInterest: null,
      investmentProperty: "1000",
      propertyPlantEquipment: "1500",
      intangibles: "300",
    }),
    filedCapital: filed([500, 0], [1000, 0]),
  }),

  // Delta, consolidated: its PN class is filed but not listed.
  annualStatement(DELTA, {
    yearToDate: income("1000", "100"),
    balance: balance({
      totalAssets: "15000",
      currentAssets: "3000",
      cash: "500",
      shortTermInvestments: "500",
      currentLiabilities: "1500",
      shortTermDebt: "300",
      longTermDebt: "1000",
      nonControllingInterest: "200",
      longTermInventories: "200",
      propertyPlantEquipment: "2500",
    }),
    filedCapital: filed([800, 0], [400, 40]),
  }),

  // Epsilon, capital table filed in thousands: 1000 registered shares over 1 filed is 1000.
  annualStatement(EPSILON, {
    yearToDate: income("500"),
    balance: balance({
      totalAssets: "6000",
      currentAssets: "1000",
      currentLiabilities: "500",
      propertyPlantEquipment: "4500",
    }),
    filedCapital: filed([1, 0], [0, 0]),
  }),
];

const shareCounts = [
  shareCount("ALFA3", 1000),
  shareCount("BETA3", 600),
  shareCount("BETA4", 1200),
  shareCount("GAMA3", 500),
  shareCount("GAMA4", 1000),
  shareCount("GAMA11", 300),
  shareCount("DELT3", 800),
  shareCount("EPSI3", 1000),
];

const candles = [
  candle("ALFA3", "2026-10-21", "11.00", 100000),
  candle("ALFA3", "2026-11-30", "12.00", 2100),
  candle("ALFA3", "2026-12-02", "12.50", 1680),
  candle("BETA3", "2026-12-02", "10.00", 4200),
  candle("BETA4", "2026-12-02", "9.00", 9800),
  candle("GAMA3", "2026-12-02", "4.00", 2100),
  candle("GAMA4", "2026-10-20", "3.00", 5000),
  candle("GAMA11", "2026-12-01", "20.00", 6300),
  candle("DELT3", "2026-12-02", "5.00", 1680),
  candle("EPSI3", "2026-12-02", "2.50", 33600),
];

const input = { view: marketView(candles), companies, statements, shareCounts, at: READING_AT };

async function read(): Promise<CompanyFundamentalsReading> {
  const result = await engine.companyFundamentals(input);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function byCompany(reading: CompanyFundamentalsReading, company: string): CompanyFundamentals {
  const found = reading.companies.find((c) => c.company === company);
  if (!found) throw new Error(`missing ${company}`);
  return found;
}

describe("companyFundamentals: reference fixture (ADR-0087)", () => {
  it("reads at the newest session closed by `at`, one row per listing, sorted by company", async () => {
    const reading = await read();
    expect(reading.session).toBe("2026-12-02");
    expect(reading.companies.map((c) => c.company)).toEqual([ALFA, BETA, GAMA, DELTA, EPSILON]);
    expect(reading.thresholds).toEqual(companyFundamentalsThresholds);
    expect(reading.notes).toEqual([]);
    expect(reading.provenance).toEqual({
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: null,
      datasetNotes: [],
    });
  });

  it("Alfa: chained quarters with a derived fourth, equity-method income out, minority interest in EV", async () => {
    // Market cap: 1000 shares x 12.50 = 12500.
    // EV: 12500 + 800 + 2000 + 700 (non-controlling) - 1000 - 500 = 14500.
    // Capital: (5000 - 1000 - 500) - (3000 - 800) + 100 + 4000 + (1500 - 500) = 6400.
    // Liquidity: (12.00 x 2100 + 12.50 x 1680) / 42 = 46200 / 42 = 1100; 2026-10-21 is outside.
    // 1310 / 14500 = 0.0903448..; 1310 / 6400 = 0.2046875, a tie, half-even to 0.204688;
    // 14500 / 1310 = 11.0687022..
    expect(byCompany(await read(), ALFA)).toEqual({
      company: ALFA,
      sector: "other",
      status: "computed",
      ticker: "ALFA3",
      statement: {
        form: "quarterly",
        periodEnd: "2026-09-30",
        version: 1,
        basis: "consolidated",
        asOf: deliveredOn("2026-11-10"),
      },
      ebit: centavos(131000),
      marketCap: centavos(1250000),
      enterpriseValue: centavos(1450000),
      capitalEmployed: centavos(640000),
      earningsYield: decimalString("0.090345"),
      returnOnCapital: decimalString("0.204688"),
      evToEbit: decimalString("11.068702"),
      averageDailyTradedValue: centavos(110000),
      flags: [],
    });
  });

  it("Beta: the annual statement as the trailing year, ON plus PN net of treasury", async () => {
    // Market cap: ON 600 x 10.00 + PN 1200 x (1 - 120/1200) x 9.00 = 6000 + 9720 = 15720.
    // EV: 15720 + 500 + 3000 + 0 - 2000 - 0 = 17220.
    // Capital: (6000 - 2000) - (2500 - 500) + 5000 = 7000.
    // Liquidity: BETA3 10.00 x 4200 / 42 = 1000; BETA4 9.00 x 9800 / 42 = 2100, the larger.
    expect(byCompany(await read(), BETA)).toEqual({
      company: BETA,
      sector: "other",
      status: "computed",
      ticker: "BETA4",
      statement: {
        form: "annual",
        periodEnd: "2026-06-30",
        version: 1,
        basis: "consolidated",
        asOf: deliveredOn("2026-09-25"),
      },
      ebit: centavos(180000),
      marketCap: centavos(1572000),
      enterpriseValue: centavos(1722000),
      capitalEmployed: centavos(700000),
      earningsYield: decimalString("0.104530"),
      returnOnCapital: decimalString("0.257143"),
      evToEbit: decimalString("9.566667"),
      averageDailyTradedValue: centavos(210000),
      flags: [],
    });
  });

  it("Gama: the unit is the most liquid ticker but never priced; PN takes ON's price", async () => {
    // GAMA4's only candle (2026-10-20) is outside the window, so PN is priced at ON's 4.00.
    // Market cap: 500 x 4.00 + 1000 x 4.00 = 6000; the unit's 300 never counts.
    // EV: 6000 + 100 + 400 - 300 - 200 = 6000 (individual: no non-controlling interest).
    // Capital: (2000 - 300 - 200) - (1000 - 100) + 1000 + 1500 + 300 = 3400.
    // Liquidity: GAMA11 20.00 x 6300 / 42 = 3000 over GAMA3's 200.
    expect(byCompany(await read(), GAMA)).toEqual({
      company: GAMA,
      sector: "other",
      status: "computed",
      ticker: "GAMA11",
      statement: {
        form: "annual",
        periodEnd: "2026-06-30",
        version: 1,
        basis: "individual",
        asOf: deliveredOn("2026-09-25"),
      },
      ebit: centavos(90000),
      marketCap: centavos(600000),
      enterpriseValue: centavos(600000),
      capitalEmployed: centavos(340000),
      earningsYield: decimalString("0.150000"),
      returnOnCapital: decimalString("0.264706"),
      evToEbit: decimalString("6.666667"),
      averageDailyTradedValue: centavos(300000),
      flags: ["priced_at_other_class"],
    });
  });

  it("Delta: the unlisted PN class estimated from the filed capital ratio", async () => {
    // PN issued: 800 x 400 / 800 = 400; outstanding 400 x (1 - 40/400) = 360, at ON's 5.00.
    // Market cap: 800 x 5.00 + 360 x 5.00 = 5800.
    // EV: 5800 + 300 + 1000 + 200 - 500 - 500 = 6300.
    // Capital: (3000 - 500 - 500) - (1500 - 300) + 200 + 2500 = 3500.
    expect(byCompany(await read(), DELTA)).toEqual({
      company: DELTA,
      sector: "other",
      status: "computed",
      ticker: "DELT3",
      statement: {
        form: "annual",
        periodEnd: "2026-06-30",
        version: 1,
        basis: "consolidated",
        asOf: deliveredOn("2026-09-25"),
      },
      ebit: centavos(90000),
      marketCap: centavos(580000),
      enterpriseValue: centavos(630000),
      capitalEmployed: centavos(350000),
      earningsYield: decimalString("0.142857"),
      returnOnCapital: decimalString("0.257143"),
      evToEbit: decimalString("7.000000"),
      averageDailyTradedValue: centavos(20000),
      flags: ["unlisted_class_estimated"],
    });
  });

  it("Epsilon: a capital table filed in thousands confirms the count", async () => {
    // Market cap 1000 x 2.50 = 2500 = EV; capital (1000 - 500) + 4500 = 5000.
    expect(byCompany(await read(), EPSILON)).toEqual({
      company: EPSILON,
      sector: "other",
      status: "computed",
      ticker: "EPSI3",
      statement: {
        form: "annual",
        periodEnd: "2026-06-30",
        version: 1,
        basis: "consolidated",
        asOf: deliveredOn("2026-09-25"),
      },
      ebit: centavos(50000),
      marketCap: centavos(250000),
      enterpriseValue: centavos(250000),
      capitalEmployed: centavos(500000),
      earningsYield: decimalString("0.200000"),
      returnOnCapital: decimalString("0.100000"),
      evToEbit: decimalString("5.000000"),
      averageDailyTradedValue: centavos(200000),
      flags: [],
    });
  });

  it("ranks the five, a three-way rank-sum tie resolved by earnings yield", async () => {
    // Earnings yield: Epsilon .2 (1), Gama .15 (2), Delta .142857 (3), Beta .10453 (4), Alfa (5).
    // Return on capital: Gama .264706 (1), Beta and Delta .257143 tie, Beta first by id (2, 3),
    // Alfa .204688 (4), Epsilon .1 (5).
    // Sums: Gama 3; Epsilon 6, Delta 6, Beta 6; Alfa 9. The tie at 6 goes by earnings yield.
    const reading = await read();
    const ranking = await engine.rankCompanies({
      companies: reading.companies,
      spec: { minAverageDailyTradedValue: centavos(0), excludeUtilities: true },
    });
    expect(ranking).toEqual({
      ok: true,
      value: {
        ranked: [
          { company: GAMA, rank: 1, earningsYieldRank: 2, returnOnCapitalRank: 1 },
          { company: EPSILON, rank: 2, earningsYieldRank: 1, returnOnCapitalRank: 5 },
          { company: DELTA, rank: 3, earningsYieldRank: 3, returnOnCapitalRank: 3 },
          { company: BETA, rank: 4, earningsYieldRank: 4, returnOnCapitalRank: 2 },
          { company: ALFA, rank: 5, earningsYieldRank: 5, returnOnCapitalRank: 4 },
        ],
        excluded: [],
      },
    });
  });
});
