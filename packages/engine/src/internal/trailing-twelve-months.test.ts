import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CompanyStatement, StatementBalance } from "../api";
import { decimalString } from "../test/support";
import { statementsVisibleAt, trailingEbit } from "./trailing-twelve-months";

const COMPANY = "12345678000195";

const emptyBalance: StatementBalance = {
  totalAssets: null,
  currentAssets: null,
  cash: null,
  shortTermInvestments: null,
  longTermReceivables: null,
  longTermInventories: null,
  longTermBiologicalAssets: null,
  investmentProperty: null,
  propertyPlantEquipment: null,
  intangibles: null,
  goodwill: null,
  currentLiabilities: null,
  shortTermDebt: null,
  longTermDebt: null,
  nonControllingInterest: null,
};

const deliveredEnd = (day: string): string => `${day}T03:00:00.000Z`;

function quarter(
  periodEnd: string,
  quarterStart: string,
  ebitQuarter: string,
  ebitYearToDate: string,
  deliveredOn: string,
  overrides: Partial<CompanyStatement> = {},
): CompanyStatement {
  return {
    company: COMPANY,
    form: "quarterly",
    periodEnd,
    version: 1,
    asOf: deliveredEnd(deliveredOn),
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart: `${periodEnd.slice(0, 4)}-01-01`,
    quarterStart,
    quarter: { ebit: decimalString(ebitQuarter), equityMethodIncome: decimalString("0") },
    yearToDate: { ebit: decimalString(ebitYearToDate), equityMethodIncome: decimalString("0") },
    balance: emptyBalance,
    filedCapital: null,
    ...overrides,
  };
}

function annual(
  periodEnd: string,
  fiscalYearStart: string,
  ebit: string,
  deliveredOn: string,
): CompanyStatement {
  return {
    company: COMPANY,
    form: "annual",
    periodEnd,
    version: 1,
    asOf: deliveredEnd(deliveredOn),
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart,
    quarterStart: null,
    quarter: null,
    yearToDate: { ebit: decimalString(ebit), equityMethodIncome: decimalString("0") },
    balance: emptyBalance,
    filedCapital: null,
  };
}

// Hand-computed: 2025 EBIT by quarter is 100.10, 200.20, 300.30 and, from the annual 1000.00
// minus the nine months' 600.60, 399.40; 2026's first quarter is 150.05. Trailing at 2026-03-31:
// 150.05 + 399.40 + 300.30 + 200.20 = 1049.95.
const HISTORY = [
  quarter("2025-03-31", "2025-01-01", "100.10", "100.10", "2025-05-10"),
  quarter("2025-06-30", "2025-04-01", "200.20", "300.30", "2025-08-10"),
  quarter("2025-09-30", "2025-07-01", "300.30", "600.60", "2025-11-10"),
  annual("2025-12-31", "2025-01-01", "1000.00", "2026-03-20"),
  quarter("2026-03-31", "2026-01-01", "150.05", "150.05", "2026-05-12"),
];

const endOfDay = (day: string): string => `${day}T23:59:59.999Z`;

function ttmAt(statements: readonly CompanyStatement[], day: string): string | null {
  return trailingEbit(statementsVisibleAt(statements, COMPANY, endOfDay(day)))?.toFixed() ?? null;
}

describe("statementsVisibleAt", () => {
  it("returns only statements visible at the instant, oldest period first", () => {
    expect(
      statementsVisibleAt(HISTORY, COMPANY, "2025-11-10T02:59:59.999Z").map((s) => s.periodEnd),
    ).toEqual(["2025-03-31", "2025-06-30"]);
    expect(
      statementsVisibleAt(HISTORY, COMPANY, "2025-11-10T03:00:00.000Z").map((s) => s.periodEnd),
    ).toEqual(["2025-03-31", "2025-06-30", "2025-09-30"]);
  });

  it("shows a restated period's old version until its replacement is visible, then the new one", () => {
    const original = quarter("2025-03-31", "2025-01-01", "100.10", "100.10", "2025-04-24");
    const restated: CompanyStatement = {
      ...original,
      version: 2,
      asOf: deliveredEnd("2025-06-27"),
      quarter: { ebit: decimalString("90.00"), equityMethodIncome: decimalString("0") },
    };
    const stored = [restated, original];

    expect(statementsVisibleAt(stored, COMPANY, "2025-04-24T02:59:59.999Z")).toEqual([]);
    expect(statementsVisibleAt(stored, COMPANY, "2025-04-24T03:00:00.000Z")).toEqual([original]);
    expect(statementsVisibleAt(stored, COMPANY, "2025-06-27T02:59:59.999Z")).toEqual([original]);
    expect(statementsVisibleAt(stored, COMPANY, "2025-06-27T03:00:00.000Z")).toEqual([restated]);
  });

  it("ignores other companies' statements", () => {
    const other = { ...quarter("2025-03-31", "2025-01-01", "1", "1", "2025-05-10"), company: "x" };
    expect(statementsVisibleAt([other], COMPANY, "2030-01-01T00:00:00.000Z")).toEqual([]);
  });

  it("orders the annual statement after a quarterly one sharing its period end", () => {
    const year = annual("2025-12-31", "2025-01-01", "10", "2026-03-20");
    const odd = quarter("2025-12-31", "2025-10-01", "1", "10", "2026-02-01");
    expect(
      statementsVisibleAt([year, odd], COMPANY, endOfDay("2026-04-01")).map((s) => s.form),
    ).toEqual(["quarterly", "annual"]);
    expect(
      statementsVisibleAt([odd, year], COMPANY, endOfDay("2026-04-01")).map((s) => s.form),
    ).toEqual(["quarterly", "annual"]);
  });

  it("never returns a statement visible after the instant, whatever the order stored", () => {
    fc.assert(
      fc.property(
        fc.shuffledSubarray(HISTORY),
        fc.date({ min: new Date("2025-01-01"), max: new Date("2026-12-31"), noInvalidDate: true }),
        (stored, date) => {
          const at = date.toISOString();
          const visible = statementsVisibleAt(stored, COMPANY, at);
          expect(visible.every((s) => s.asOf <= at)).toBe(true);
          expect(visible).toEqual(statementsVisibleAt([...stored].reverse(), COMPANY, at));
        },
      ),
    );
  });
});

describe("trailingEbit", () => {
  it("sums the last four quarters, deriving the fourth as the annual minus nine months", () => {
    expect(ttmAt(HISTORY, "2026-06-01")).toBe("1049.95");
  });

  it("takes the annual statement itself when it is the newest", () => {
    expect(ttmAt(HISTORY, "2026-04-01")).toBe("1000");
  });

  it("leaves EBIT unknown when the newest annual statement is a stub, not a year", () => {
    const stub = annual("2025-12-31", "2025-07-01", "500.00", "2026-03-20");
    expect(trailingEbit([stub])).toBeNull();
  });

  it("reads a 360-day annual statement as a year and a 359-day one as a stub", () => {
    expect(trailingEbit([annual("2025-12-31", "2025-01-05", "7", "2026-03-20")])?.toFixed()).toBe(
      "7",
    );
    expect(trailingEbit([annual("2025-12-31", "2025-01-06", "7", "2026-03-20")])).toBeNull();
  });

  it("leaves EBIT unknown when the chain mixes consolidated and individual statements", () => {
    const mixed = HISTORY.map((s) =>
      s.form === "quarterly" ? { ...s, basis: "individual" as const } : s,
    );
    expect(ttmAt(mixed, "2026-06-01")).toBeNull();
  });

  it("leaves EBIT unknown when the chain mixes charts", () => {
    const mixed = HISTORY.map((s, index) =>
      index === 1 ? { ...s, chart: "financial" as const } : s,
    );
    expect(ttmAt(mixed, "2026-06-01")).toBeNull();
  });

  it("leaves EBIT unknown when a quarter in the chain is missing", () => {
    expect(ttmAt(HISTORY, "2025-11-10")).toBeNull();
  });

  it("leaves EBIT unknown when the fourth quarter has no nine months to subtract", () => {
    expect(
      ttmAt(
        HISTORY.filter((s) => s.periodEnd !== "2025-09-30"),
        "2026-06-01",
      ),
    ).toBeNull();
  });

  it("leaves EBIT unknown when a quarterly statement carries no quarter of its own", () => {
    const noQuarter = HISTORY.map((s) =>
      s.periodEnd === "2025-06-30" ? { ...s, quarterStart: null } : s,
    );
    expect(ttmAt(noQuarter, "2026-06-01")).toBeNull();
    const noIncome = HISTORY.map((s) =>
      s.periodEnd === "2025-06-30" ? { ...s, quarter: null } : s,
    );
    expect(ttmAt(noIncome, "2026-06-01")).toBeNull();
  });

  it("subtracts the equity-method result of every quarter (3.05 minus 3.04.06)", () => {
    const withEquity = HISTORY.map((s) =>
      s.periodEnd === "2026-03-31"
        ? {
            ...s,
            quarter: { ebit: decimalString("150.05"), equityMethodIncome: decimalString("50.05") },
          }
        : s,
    );
    // 1049.95 - 50.05 = 999.90
    expect(ttmAt(withEquity, "2026-06-01")).toBe("999.9");
  });

  it("leaves EBIT unknown when any quarter lacks the equity-method line", () => {
    const missing = HISTORY.map((s) =>
      s.periodEnd === "2025-06-30"
        ? { ...s, quarter: { ebit: decimalString("200.20"), equityMethodIncome: null } }
        : s,
    );
    expect(ttmAt(missing, "2026-06-01")).toBeNull();
  });

  it("leaves EBIT unknown when the annual year to date lacks a line", () => {
    const missing = HISTORY.map((s) =>
      s.form === "annual" ? { ...s, yearToDate: { ebit: null, equityMethodIncome: null } } : s,
    );
    expect(ttmAt(missing, "2026-06-01")).toBeNull();
  });

  it("is null with no statement", () => {
    expect(trailingEbit([])).toBeNull();
  });

  it("matches Petrobras' trailing EBIT at the first quarter of 2026 (ADR-0083's recorded files)", () => {
    // In R$ thousand as filed: Q1 2026 41,270,000 + Q4 2025 (145,628,000 - 117,143,000 =
    // 28,485,000) + Q3 2025 43,635,000 + Q2 2025 30,468,000 = 143,858,000.
    const petrobras = [
      quarter("2025-06-30", "2025-04-01", "30468000", "0", "2025-08-10"),
      quarter("2025-09-30", "2025-07-01", "43635000", "117143000", "2025-11-10"),
      annual("2025-12-31", "2025-01-01", "145628000", "2026-03-20"),
      quarter("2026-03-31", "2026-01-01", "41270000", "41270000", "2026-05-12"),
    ];
    expect(ttmAt(petrobras, "2026-06-01")).toBe("143858000");
  });
});
