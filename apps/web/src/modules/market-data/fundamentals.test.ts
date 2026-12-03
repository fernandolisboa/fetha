import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { CompanyStatement } from "./adapters/cvm/schema";
import { parseCompanyStatements } from "./adapters/cvm/statements-parser";
import { fundamentalsAsOf, trailingTwelveMonths } from "./fundamentals";

const CNPJ = "12345678000195";

function statement(overrides: Partial<CompanyStatement>): CompanyStatement {
  return {
    cnpj: CNPJ,
    form: "itr",
    periodEnd: "2025-03-31",
    version: 1,
    deliveredOn: "2025-05-10",
    companyName: "EXEMPLO S.A.",
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart: "2025-01-01",
    quarterStart: "2025-01-01",
    revenueQuarter: null,
    ebitQuarter: null,
    netIncomeQuarter: null,
    revenueYearToDate: null,
    ebitYearToDate: null,
    netIncomeYearToDate: null,
    totalAssets: null,
    currentAssets: null,
    cash: null,
    shortTermInvestments: null,
    propertyPlantEquipment: null,
    currentLiabilities: null,
    shortTermDebt: null,
    longTermDebt: null,
    equity: null,
    equityMethodIncomeQuarter: null,
    equityMethodIncomeYearToDate: null,
    nonControllingInterest: null,
    longTermReceivables: null,
    longTermInventories: null,
    longTermBiologicalAssets: null,
    investmentProperty: null,
    intangibles: null,
    goodwill: null,
    sharesOn: null,
    sharesPn: null,
    shareCountScale: "unknown",
    filedOnCapital: null,
    filedPnCapital: null,
    filedOnTreasury: null,
    filedPnTreasury: null,
    documentUrl: null,
    ...overrides,
  };
}

function quarter(
  periodEnd: string,
  quarterStart: string,
  ebitQuarter: string,
  ebitYearToDate: string,
  deliveredOn: string,
): CompanyStatement {
  return statement({ periodEnd, quarterStart, ebitQuarter, ebitYearToDate, deliveredOn });
}

function annual(
  periodEnd: string,
  fiscalYearStart: string,
  ebit: string,
  deliveredOn: string,
): CompanyStatement {
  return statement({
    form: "dfp",
    periodEnd,
    fiscalYearStart,
    quarterStart: null,
    ebitYearToDate: ebit,
    deliveredOn,
  });
}

// Hand-computed: 2025 EBIT by quarter is 100.10, 200.20, 300.30 and, from
// the annual 1000.00 minus the nine months' 600.60, 399.40; 2026's first
// quarter is 150.05. Trailing at 2026-03-31: 150.05 + 399.40 + 300.30 +
// 200.20 = 1049.95.
const HISTORY = [
  quarter("2025-03-31", "2025-01-01", "100.10", "100.10", "2025-05-10"),
  quarter("2025-06-30", "2025-04-01", "200.20", "300.30", "2025-08-10"),
  quarter("2025-09-30", "2025-07-01", "300.30", "600.60", "2025-11-10"),
  annual("2025-12-31", "2025-01-01", "1000.00", "2026-03-20"),
  quarter("2026-03-31", "2026-01-01", "150.05", "150.05", "2026-05-12"),
];

describe("fundamentalsAsOf", () => {
  it("returns only statements delivered on or before the date", () => {
    expect(fundamentalsAsOf(HISTORY, CNPJ, "2025-11-09").map((s) => s.periodEnd)).toEqual([
      "2025-03-31",
      "2025-06-30",
    ]);
    expect(fundamentalsAsOf(HISTORY, CNPJ, "2025-11-10").map((s) => s.periodEnd)).toEqual([
      "2025-03-31",
      "2025-06-30",
      "2025-09-30",
    ]);
  });

  it("shows a restated period's old version until its replacement is delivered, then the new one", () => {
    const original = quarter("2025-03-31", "2025-01-01", "100.10", "100.10", "2025-04-24");
    const restated = { ...original, version: 2, deliveredOn: "2025-06-27", ebitQuarter: "90.00" };
    const stored = [restated, original];

    expect(fundamentalsAsOf(stored, CNPJ, "2025-04-23")).toEqual([]);
    expect(fundamentalsAsOf(stored, CNPJ, "2025-04-24")).toEqual([original]);
    expect(fundamentalsAsOf(stored, CNPJ, "2025-06-26")).toEqual([original]);
    expect(fundamentalsAsOf(stored, CNPJ, "2025-06-27")).toEqual([restated]);
  });

  it("ignores other companies' statements", () => {
    const other = statement({ cnpj: "98765432000198" });
    expect(fundamentalsAsOf([other], CNPJ, "2030-01-01")).toEqual([]);
  });

  it("never returns a statement delivered after the date, whatever the order stored", () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(HISTORY),
        fc.date({ min: new Date("2025-01-01"), max: new Date("2026-12-31"), noInvalidDate: true }),
        (stored, at) => {
          const date = at.toISOString().slice(0, 10);
          const visible = fundamentalsAsOf(stored, CNPJ, date);
          expect(visible.every((s) => s.deliveredOn <= date)).toBe(true);
          expect(visible).toEqual(fundamentalsAsOf([...stored].reverse(), CNPJ, date));
        },
      ),
    );
  });
});

describe("trailingTwelveMonths", () => {
  it("sums the last four quarters, deriving the fourth as the annual minus nine months", () => {
    const trailing = trailingTwelveMonths(fundamentalsAsOf(HISTORY, CNPJ, "2026-06-01"));
    expect(trailing?.periodEnd).toBe("2026-03-31");
    expect(trailing?.ebit?.toFixed()).toBe("1049.95");
  });

  it("takes the annual statement itself when it is the newest", () => {
    const trailing = trailingTwelveMonths(fundamentalsAsOf(HISTORY, CNPJ, "2026-04-01"));
    expect(trailing?.periodEnd).toBe("2025-12-31");
    expect(trailing?.form).toBe("dfp");
    expect(trailing?.ebit?.toFixed()).toBe("1000");
  });

  it("leaves income unknown when the newest annual statement is a stub, not a year", () => {
    const stub = annual("2025-12-31", "2025-07-01", "500.00", "2026-03-20");
    const trailing = trailingTwelveMonths([stub]);
    expect(trailing?.periodEnd).toBe("2025-12-31");
    expect(trailing?.ebit).toBeNull();
  });

  it("leaves income unknown when the chain mixes consolidated and individual statements", () => {
    const mixed = HISTORY.map((s) =>
      s.form === "itr" ? { ...s, basis: "individual" as const } : s,
    );
    const trailing = trailingTwelveMonths(fundamentalsAsOf(mixed, CNPJ, "2026-06-01"));
    expect(trailing?.periodEnd).toBe("2026-03-31");
    expect(trailing?.ebit).toBeNull();
  });

  it("leaves income unknown when the chain mixes charts", () => {
    const mixed = HISTORY.map((s, index) =>
      index === 1 ? { ...s, chart: "financial" as const } : s,
    );
    const trailing = trailingTwelveMonths(fundamentalsAsOf(mixed, CNPJ, "2026-06-01"));
    expect(trailing?.ebit).toBeNull();
  });

  it("leaves income unknown when a quarter in the chain is missing", () => {
    const trailing = trailingTwelveMonths(fundamentalsAsOf(HISTORY, CNPJ, "2025-11-10"));
    expect(trailing?.periodEnd).toBe("2025-09-30");
    expect(trailing?.ebit).toBeNull();
  });

  it("leaves a line unknown when any quarter lacks it", () => {
    const withoutRevenue = HISTORY.map((s) =>
      s.form === "itr" ? { ...s, revenueQuarter: "1", revenueYearToDate: "1" } : s,
    );
    const trailing = trailingTwelveMonths(fundamentalsAsOf(withoutRevenue, CNPJ, "2026-06-01"));
    expect(trailing?.revenue).toBeNull();
    expect(trailing?.ebit?.toFixed()).toBe("1049.95");
  });

  it("takes balance-sheet lines and share counts from the newest statement", () => {
    const newest = {
      ...HISTORY[4],
      cash: "10.5",
      equity: "99",
      sharesOn: "1000",
      sharesPn: "0",
    } as CompanyStatement;
    const trailing = trailingTwelveMonths([...HISTORY.slice(0, 4), newest]);
    expect(trailing?.cash?.toFixed()).toBe("10.5");
    expect(trailing?.equity?.toFixed()).toBe("99");
    expect(trailing?.sharesOn?.toFixed()).toBe("1000");
    expect(trailing?.currentAssets).toBeNull();
  });

  it("is null with no statement", () => {
    expect(trailingTwelveMonths([])).toBeNull();
  });
});

function readEntries(directory: string): Map<string, string> {
  const folder = path.join(
    import.meta.dirname,
    "adapters",
    "cvm",
    "fixtures",
    "statements",
    directory,
  );
  return new Map(
    readdirSync(folder).map((name) => [
      name,
      readFileSync(path.join(folder, name), { encoding: "latin1" }),
    ]),
  );
}

describe("trailingTwelveMonths on the recorded CVM files", () => {
  it("matches Petrobras' trailing EBIT at the first quarter of 2026, computed by hand", () => {
    const stored = [
      ...parseCompanyStatements("itr", 2025, readEntries("itr-2025")).statements,
      ...parseCompanyStatements("dfp", 2025, readEntries("dfp-2025")).statements,
      ...parseCompanyStatements("itr", 2026, readEntries("itr-2026")).statements,
    ];
    // In R$ thousand as filed: Q1 2026 41,270,000 + Q4 2025 (145,628,000 −
    // 117,143,000 = 28,485,000) + Q3 2025 43,635,000 + Q2 2025 30,468,000.
    const trailing = trailingTwelveMonths(fundamentalsAsOf(stored, "33000167000101", "2026-06-01"));
    expect(trailing?.periodEnd).toBe("2026-03-31");
    expect(trailing?.ebit?.toFixed()).toBe("143858000000");
  });
});
