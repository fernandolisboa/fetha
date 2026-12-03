import { describe, expect, it } from "vitest";
import type {
  Candle,
  CompanyFundamentals,
  CompanyFundamentalsInput,
  CompanyListing,
  CompanyStatement,
  CorporateActionFactor,
  ListedShareCount,
  Result,
  CompanyFundamentalsReading,
} from "../api";
import { addDays } from "./calendar-days";
import { computeCompanyFundamentals } from "./company-fundamentals";
import {
  annualStatement,
  balance,
  candle,
  corporateAction,
  COUNT_SESSION,
  dailySessions,
  deliveredOn,
  filed,
  income,
  listing,
  marketView,
  quarterlyStatement,
  READING_AT,
  READING_DAY,
  shareCount,
} from "../test/company-fundamentals-fixture";
import { centavos, decimalString } from "../test/support";

const provenanceBase = {
  engineVersion: "0.0.0-test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [] as string[],
};

const X = "99999999000199";

// The base company: one ON ticker, 1000 shares at 10.00 (market cap = EV = 10000), EBIT 100,
// capital 500 (PP&E), liquidity 10.00 x 420 / 42 = 100.
const baseListing = listing(X, [["XPTO3", "on"]]);
const baseStatement = annualStatement(X, {
  yearToDate: income("100"),
  balance: balance({ propertyPlantEquipment: "500" }),
  filedCapital: filed([1000, 0], [0, 0]),
});
const baseCandles = [candle("XPTO3", READING_DAY, "10.00", 420)];
const baseCounts = [shareCount("XPTO3", 1000)];

type Scenario = {
  companies?: CompanyListing[];
  statements?: CompanyStatement[];
  shareCounts?: ListedShareCount[];
  candles?: Candle[];
  corporateActions?: CorporateActionFactor[];
  at?: string;
};

function run(scenario: Scenario = {}): Result<CompanyFundamentalsReading> {
  const input: CompanyFundamentalsInput = {
    view: marketView(scenario.candles ?? baseCandles, scenario.corporateActions ?? []),
    companies: scenario.companies ?? [baseListing],
    statements: scenario.statements ?? [baseStatement],
    shareCounts: scenario.shareCounts ?? baseCounts,
    at: scenario.at ?? READING_AT,
  };
  return computeCompanyFundamentals(input, provenanceBase);
}

function readOne(scenario: Scenario = {}): CompanyFundamentals {
  const result = run(scenario);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const first = result.value.companies[0];
  if (!first) throw new Error("no company read");
  return first;
}

const noFigures = {
  ebit: null,
  marketCap: null,
  enterpriseValue: null,
  capitalEmployed: null,
  earningsYield: null,
  returnOnCapital: null,
  evToEbit: null,
};

describe("companyFundamentals: the base company", () => {
  it("is computed", () => {
    expect(readOne()).toEqual({
      company: X,
      sector: "other",
      status: "computed",
      ticker: "XPTO3",
      statement: {
        form: "annual",
        periodEnd: "2026-06-30",
        version: 1,
        basis: "consolidated",
        asOf: deliveredOn("2026-09-25"),
      },
      ebit: centavos(10000),
      marketCap: centavos(1000000),
      enterpriseValue: centavos(1000000),
      capitalEmployed: centavos(50000),
      earningsYield: decimalString("0.010000"),
      returnOnCapital: decimalString("0.200000"),
      evToEbit: decimalString("100.000000"),
      averageDailyTradedValue: centavos(10000),
      flags: [],
    });
  });
});

describe("companyFundamentals: statuses", () => {
  it("financial by sector: no figure, but the statement, ticker and liquidity are kept", () => {
    const read = readOne({ companies: [listing(X, [["XPTO3", "on"]], "financial")] });
    expect(read).toMatchObject({
      sector: "financial",
      status: "financial",
      ticker: "XPTO3",
      statement: { periodEnd: "2026-06-30" },
      averageDailyTradedValue: centavos(10000),
      flags: [],
      ...noFigures,
    });
  });

  it("financial when the newest statement uses the financial chart, whatever the sector", () => {
    const read = readOne({ statements: [{ ...baseStatement, chart: "financial" }] });
    expect(read).toMatchObject({ sector: "other", status: "financial", ...noFigures });
  });

  it("financial precedes no_statement", () => {
    const read = readOne({
      companies: [listing(X, [["XPTO3", "on"]], "financial")],
      statements: [],
    });
    expect(read.status).toBe("financial");
    expect(read.statement).toBeNull();
  });

  it("no_statement with no statement, an unlisted company's statements being ignored", () => {
    const read = readOne({ statements: [{ ...baseStatement, company: "someone-else" }] });
    expect(read).toMatchObject({ status: "no_statement", statement: null, ...noFigures });
    expect(read.ticker).toBe("XPTO3");
    expect(read.averageDailyTradedValue).toBe(10000);
  });

  it("no_statement when the only statement is delivered after `at`", () => {
    const late = { ...baseStatement, asOf: "2026-12-02T21:00:00.001Z" };
    expect(readOne({ statements: [late] }).status).toBe("no_statement");
    expect(readOne({ statements: [{ ...late, asOf: READING_AT }] }).status).toBe("computed");
  });

  it("a period end exactly 200 days before the reading session is not stale; 201 is", () => {
    const endingDaysAgo = (days: number): CompanyStatement => {
      const periodEnd = addDays(READING_DAY, -days);
      return { ...baseStatement, periodEnd, fiscalYearStart: addDays(periodEnd, -364) };
    };
    expect(readOne({ statements: [endingDaysAgo(200)] }).status).toBe("computed");
    const stale = readOne({ statements: [endingDaysAgo(201)] });
    expect(stale).toMatchObject({ status: "stale_statement", ...noFigures, flags: [] });
    expect(stale.statement?.periodEnd).toBe(addDays(READING_DAY, -201));
  });

  it("incomplete_statement when the trailing chain is broken, other figures still filled", () => {
    const lone = quarterlyStatement(X, "2026-09-30", "2026-07-01", income("10"), income("30"), {
      balance: balance({ propertyPlantEquipment: "500" }),
      filedCapital: filed([1000, 0], [0, 0]),
    });
    expect(readOne({ statements: [lone] })).toMatchObject({
      status: "incomplete_statement",
      ebit: null,
      marketCap: centavos(1000000),
      enterpriseValue: centavos(1000000),
      capitalEmployed: centavos(50000),
      earningsYield: null,
      returnOnCapital: null,
      evToEbit: null,
    });
  });

  it("incomplete_statement when an enterprise-value line is empty; capital still read", () => {
    const read = readOne({
      statements: [
        {
          ...baseStatement,
          balance: balance({ propertyPlantEquipment: "500", longTermDebt: null }),
        },
      ],
    });
    expect(read).toMatchObject({
      status: "incomplete_statement",
      ebit: centavos(10000),
      marketCap: centavos(1000000),
      enterpriseValue: null,
      capitalEmployed: centavos(50000),
      earningsYield: null,
      returnOnCapital: decimalString("0.200000"),
      evToEbit: null,
    });
  });

  it("incomplete_statement when a capital line is empty; enterprise value still read", () => {
    const read = readOne({
      statements: [{ ...baseStatement, balance: balance({ goodwill: null }) }],
    });
    expect(read).toMatchObject({
      status: "incomplete_statement",
      enterpriseValue: centavos(1000000),
      capitalEmployed: null,
      earningsYield: decimalString("0.010000"),
      returnOnCapital: null,
    });
  });

  it("incomplete_statement when total assets are zero or empty (ADR-0083's placeholders)", () => {
    for (const totalAssets of ["0", null]) {
      const read = readOne({
        statements: [
          { ...baseStatement, balance: balance({ propertyPlantEquipment: "500", totalAssets }) },
        ],
      });
      expect(read.status).toBe("incomplete_statement");
      expect(read.earningsYield).toBe("0.010000");
    }
  });

  it("needs non-controlling interest on a consolidated statement only", () => {
    const withoutMinority = balance({
      propertyPlantEquipment: "500",
      nonControllingInterest: null,
    });
    expect(readOne({ statements: [{ ...baseStatement, balance: withoutMinority }] }).status).toBe(
      "incomplete_statement",
    );
    expect(
      readOne({
        statements: [{ ...baseStatement, basis: "individual", balance: withoutMinority }],
      }).status,
    ).toBe("computed");
  });

  it("needs goodwill on a consolidated statement only", () => {
    const withoutGoodwill = balance({ propertyPlantEquipment: "500", goodwill: null });
    expect(readOne({ statements: [{ ...baseStatement, balance: withoutGoodwill }] })).toMatchObject(
      { status: "incomplete_statement", capitalEmployed: null, returnOnCapital: null },
    );
    expect(
      readOne({
        statements: [{ ...baseStatement, basis: "individual", balance: withoutGoodwill }],
      }),
    ).toMatchObject({
      status: "computed",
      capitalEmployed: centavos(50000),
      returnOnCapital: decimalString("0.200000"),
    });
  });

  it("reads goodwill as zero on an individual statement, whatever it carries", () => {
    // Capital: 500 (PP&E) + (300 intangibles - goodwill); 800 when goodwill counts as zero.
    const withGoodwill = balance({
      propertyPlantEquipment: "500",
      intangibles: "300",
      goodwill: "200",
    });
    expect(
      readOne({ statements: [{ ...baseStatement, balance: withGoodwill }] }).capitalEmployed,
    ).toBe(60000);
    expect(
      readOne({
        statements: [{ ...baseStatement, basis: "individual", balance: withGoodwill }],
      }).capitalEmployed,
    ).toBe(80000);
  });

  it("ignores non-controlling interest on an individual statement", () => {
    const minority = balance({ propertyPlantEquipment: "500", nonControllingInterest: "5000" });
    expect(readOne({ statements: [{ ...baseStatement, balance: minority }] }).enterpriseValue).toBe(
      1500000,
    );
    expect(
      readOne({ statements: [{ ...baseStatement, basis: "individual", balance: minority }] })
        .enterpriseValue,
    ).toBe(1000000);
  });

  it("no_price when no class ticker traded in the window; statement figures kept", () => {
    const read = readOne({ candles: [candle("XPTO3", "2026-10-21", "10.00", 420)] });
    expect(read).toMatchObject({
      status: "no_price",
      ticker: "XPTO3",
      averageDailyTradedValue: centavos(0),
      ebit: centavos(10000),
      marketCap: null,
      enterpriseValue: null,
      capitalEmployed: centavos(50000),
      earningsYield: null,
      returnOnCapital: decimalString("0.200000"),
      evToEbit: null,
      flags: [],
    });
  });

  it("no_price for a company whose only listed ticker is a unit", () => {
    const read = readOne({
      companies: [listing(X, [["XPTO11", "unit"]])],
      candles: [candle("XPTO11", READING_DAY, "10.00", 420)],
      shareCounts: [shareCount("XPTO11", 1000)],
    });
    expect(read).toMatchObject({
      status: "no_price",
      ticker: "XPTO11",
      averageDailyTradedValue: centavos(10000),
      marketCap: null,
    });
  });

  it("no_price for a company with no ticker at all, which has no representative and no liquidity", () => {
    const read = readOne({ companies: [listing(X, [])] });
    expect(read).toMatchObject({ status: "no_price", ticker: null, averageDailyTradedValue: 0 });
  });

  it("no_share_count with no registry count", () => {
    expect(readOne({ shareCounts: [] })).toMatchObject({
      status: "no_share_count",
      marketCap: null,
      enterpriseValue: null,
      earningsYield: null,
      returnOnCapital: decimalString("0.200000"),
    });
  });

  it("no_share_count when a listed class has no count even though the other has", () => {
    const read = readOne({
      companies: [
        listing(X, [
          ["XPTO3", "on"],
          ["XPTO4", "pn"],
        ]),
      ],
      candles: [...baseCandles, candle("XPTO4", READING_DAY, "10.00", 1)],
    });
    expect(read).toMatchObject({ status: "no_share_count", marketCap: null });
  });

  it("uses a count exactly 100 days old, not one 101 days old", () => {
    const aged = (days: number): ListedShareCount[] => [
      shareCount("XPTO3", 1000, addDays(READING_DAY, -days)),
    ];
    expect(readOne({ shareCounts: aged(100) }).status).toBe("computed");
    expect(readOne({ shareCounts: aged(101) }).status).toBe("no_share_count");
  });

  it("ignores a count published after `at`", () => {
    const late = shareCount("XPTO3", 1000, COUNT_SESSION, "2026-12-02T21:00:00.001Z");
    expect(readOne({ shareCounts: [late] }).status).toBe("no_share_count");
  });

  it("drops a count a later corporate action on any of the company's tickers put on the old scale", () => {
    const companies = [
      listing(X, [
        ["XPTO3", "on"],
        ["XPTO11", "unit"],
      ]),
    ];
    const after = (ticker: string, exDate: string): CompanyFundamentals =>
      readOne({ companies, corporateActions: [corporateAction(ticker, exDate)] });
    expect(after("XPTO3", "2026-11-13").status).toBe("no_share_count");
    expect(after("XPTO11", READING_DAY).status).toBe("no_share_count");
    expect(after("XPTO3", COUNT_SESSION).status).toBe("computed");
    expect(after("XPTO3", addDays(READING_DAY, 1)).status).toBe("computed");
    expect(after("OTHER3", "2026-11-13").status).toBe("computed");
  });

  it("ignores a corporate action not yet visible at `at`", () => {
    const unseen = corporateAction("XPTO3", "2026-11-20", "2026-12-02T21:00:00.001Z");
    expect(readOne({ corporateActions: [unseen] }).status).toBe("computed");
  });

  it("follows the precedence incomplete_statement, no_price, no_share_count", () => {
    const incomplete = { ...baseStatement, balance: balance({ cash: null }) };
    expect(readOne({ statements: [incomplete], candles: [], shareCounts: [] }).status).toBe(
      "incomplete_statement",
    );
    expect(readOne({ candles: [], shareCounts: [] }).status).toBe("no_price");
    expect(
      readOne({
        statements: [{ ...baseStatement, chart: "financial", periodEnd: "2025-01-31" }],
      }).status,
    ).toBe("financial");
    expect(
      readOne({
        statements: [{ ...incomplete, periodEnd: "2025-01-31", fiscalYearStart: "2024-02-01" }],
      }).status,
    ).toBe("stale_statement");
  });
});

describe("companyFundamentals: statement versions", () => {
  it("reads the newest visible version of a period; a later restatement is unseen until delivered", () => {
    const restated: CompanyStatement = {
      ...baseStatement,
      version: 2,
      asOf: deliveredOn("2026-11-30"),
      yearToDate: income("200"),
    };
    const read = readOne({ statements: [restated, baseStatement] });
    expect(read.ebit).toBe(20000);
    expect(read.statement?.version).toBe(2);
    const before = readOne({
      statements: [restated, baseStatement],
      at: "2026-11-30T21:00:00.000Z",
    });
    expect(before.ebit).toBe(10000);
    expect(before.statement?.version).toBe(1);
  });
});

describe("companyFundamentals: shares and market cap", () => {
  const onPn = listing(X, [
    ["XPTO3", "on"],
    ["XPTO5", "pn"],
    ["XPTO6", "pn"],
  ]);

  it("takes the largest count among a class's tickers", () => {
    const read = readOne({
      companies: [onPn],
      statements: [{ ...baseStatement, filedCapital: filed([1000, 0], [1200, 0]) }],
      shareCounts: [
        shareCount("XPTO3", 1000),
        shareCount("XPTO5", 1100),
        shareCount("XPTO6", 1200),
      ],
      candles: [...baseCandles, candle("XPTO5", READING_DAY, "5.00", 1)],
    });
    // 1000 x 10.00 + 1200 x 5.00 = 16000
    expect(read.marketCap).toBe(1600000);
    expect(read.flags).toEqual([]);
  });

  it("prices a class at its most liquid ticker's newest close in the window", () => {
    const read = readOne({
      companies: [onPn],
      statements: [{ ...baseStatement, filedCapital: filed([1000, 0], [1000, 0]) }],
      shareCounts: [
        shareCount("XPTO3", 1000),
        shareCount("XPTO5", 1000),
        shareCount("XPTO6", 1000),
      ],
      candles: [
        ...baseCandles,
        candle("XPTO5", "2026-11-30", "4.00", 100),
        candle("XPTO5", "2026-12-01", "6.00", 100),
        candle("XPTO6", READING_DAY, "9.00", 10),
      ],
    });
    // PN at XPTO5's 2026-12-01 close (600 + 400 traded over XPTO6's 90): 10000 + 6000.
    expect(read.marketCap).toBe(1600000);
  });

  it("reads each ticker's newest count, not an older larger one", () => {
    const read = readOne({
      shareCounts: [shareCount("XPTO3", 2000, "2026-11-01"), shareCount("XPTO3", 1000)],
    });
    expect(read.marketCap).toBe(1000000);
  });

  it("prices ON at PN's price when ON has no close in the window", () => {
    const read = readOne({
      companies: [
        listing(X, [
          ["XPTO3", "on"],
          ["XPTO4", "pn"],
        ]),
      ],
      statements: [{ ...baseStatement, filedCapital: filed([1000, 0], [500, 0]) }],
      shareCounts: [shareCount("XPTO3", 1000), shareCount("XPTO4", 500)],
      candles: [candle("XPTO4", READING_DAY, "8.00", 420)],
    });
    // (1000 + 500) x 8.00 = 12000
    expect(read).toMatchObject({
      status: "computed",
      ticker: "XPTO4",
      marketCap: centavos(1200000),
      flags: ["priced_at_other_class"],
    });
  });

  it("skips the treasury ratio when treasury exceeds capital or capital is zero", () => {
    const withFiled = (on: [number, number]): CompanyFundamentals =>
      readOne({ statements: [{ ...baseStatement, filedCapital: filed(on, [0, 0]) }] });
    expect(withFiled([1000, 1001]).marketCap).toBe(1000000);
    expect(withFiled([1000, 1000]).marketCap).toBe(0);
    expect(withFiled([1000, 250]).marketCap).toBe(750000);
    const zero = withFiled([0, 0]);
    expect(zero.marketCap).toBe(1000000);
    expect(zero.flags).toEqual(["share_count_unconfirmed"]);
  });

  it("does not estimate an unlisted class without a listed class count", () => {
    const read = readOne({
      statements: [{ ...baseStatement, filedCapital: filed([1000, 0], [500, 0]) }],
      shareCounts: [],
    });
    expect(read.status).toBe("no_share_count");
  });

  it("does not estimate an unlisted class when the listed class filed no capital", () => {
    const read = readOne({
      statements: [{ ...baseStatement, filedCapital: filed([0, 0], [500, 0]) }],
    });
    expect(read.marketCap).toBe(1000000);
    expect(read.flags).toEqual(["share_count_unconfirmed"]);
  });
});

describe("companyFundamentals: figures past a safe integer of centavos", () => {
  const Y = "88888888000188";
  const HUGE = "100000000000000000000";
  const healthy = {
    companies: [baseListing, listing(Y, [["YYYY3", "on"]])],
    candles: [...baseCandles, candle("YYYY3", READING_DAY, "10.00", 420)],
    shareCounts: [...baseCounts, shareCount("YYYY3", 1000)],
  };

  function readBoth(other: CompanyStatement, scenario: Scenario = {}) {
    const result = run({ ...healthy, statements: [baseStatement, other], ...scenario });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const byId = (id: string) => result.value.companies.find((c) => c.company === id);
    return { x: byId(X), y: byId(Y) };
  }

  it("reads an overflowing EBIT as incomplete_statement for that company only", () => {
    const { x, y } = readBoth({ ...baseStatement, company: Y, yearToDate: income(HUGE) });
    expect(x?.status).toBe("computed");
    expect(y).toMatchObject({
      status: "incomplete_statement",
      ebit: null,
      marketCap: centavos(1000000),
      enterpriseValue: centavos(1000000),
      capitalEmployed: centavos(50000),
      earningsYield: null,
      returnOnCapital: null,
      evToEbit: null,
    });
  });

  it("reads an overflowing capital employed as incomplete_statement for that company only", () => {
    const { x, y } = readBoth({
      ...baseStatement,
      company: Y,
      balance: balance({ propertyPlantEquipment: HUGE }),
    });
    expect(x?.status).toBe("computed");
    expect(y).toMatchObject({
      status: "incomplete_statement",
      ebit: centavos(10000),
      capitalEmployed: null,
      returnOnCapital: null,
      earningsYield: decimalString("0.010000"),
    });
  });

  it("reads an overflowing enterprise value as incomplete_statement, market cap kept", () => {
    const { x, y } = readBoth({
      ...baseStatement,
      company: Y,
      balance: balance({ propertyPlantEquipment: "500", longTermDebt: HUGE }),
    });
    expect(x?.status).toBe("computed");
    expect(y).toMatchObject({
      status: "incomplete_statement",
      marketCap: centavos(1000000),
      enterpriseValue: null,
      earningsYield: null,
      evToEbit: null,
      returnOnCapital: decimalString("0.200000"),
    });
  });

  it("reads an overflowing market cap as no_share_count for that company only", () => {
    const { x, y } = readBoth(
      { ...baseStatement, company: Y },
      { shareCounts: [...baseCounts, shareCount("YYYY3", 9_000_000_000_000_000)] },
    );
    expect(x?.status).toBe("computed");
    expect(y).toMatchObject({
      status: "no_share_count",
      ebit: centavos(10000),
      marketCap: null,
      enterpriseValue: null,
      capitalEmployed: centavos(50000),
      earningsYield: null,
      returnOnCapital: decimalString("0.200000"),
      evToEbit: null,
      flags: [],
    });
  });

  it("keeps the earlier statuses ahead of an overflow", () => {
    const hugeCount = { shareCounts: [...baseCounts, shareCount("YYYY3", 9_000_000_000_000_000)] };
    const incomplete = { ...baseStatement, company: Y, balance: balance({ cash: null }) };
    expect(readBoth(incomplete, hugeCount).y?.status).toBe("incomplete_statement");
    const financial = { ...baseStatement, company: Y, chart: "financial" as const };
    expect(readBoth(financial, hugeCount).y?.status).toBe("financial");
    const hugeEbit = { ...baseStatement, company: Y, yearToDate: income(HUGE) };
    expect(readBoth(hugeEbit, { candles: baseCandles }).y?.status).toBe("incomplete_statement");
  });

  it("still refuses the whole reading, without a throw, when traded value overflows", () => {
    const result = run({
      candles: [candle("XPTO3", READING_DAY, "1000000000000", 9_000_000_000_000)],
    });
    expect(result).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "companies[0]",
        message: expect.stringContaining("safe integer of centavos") as string,
      },
    });
  });
});

describe("companyFundamentals: flags", () => {
  const unconfirmed = (shares: number, filedOn: number): string[] =>
    readOne({
      statements: [{ ...baseStatement, filedCapital: filed([filedOn, 0], [0, 0]) }],
      shareCounts: [shareCount("XPTO3", shares)],
    }).flags;

  it("confirms a count within 0.8 to 1.25 of the filed capital, or of a thousand times it", () => {
    expect(unconfirmed(800, 1000)).toEqual([]);
    expect(unconfirmed(1250, 1000)).toEqual([]);
    expect(unconfirmed(800, 1)).toEqual([]);
    expect(unconfirmed(1250, 1)).toEqual([]);
    expect(unconfirmed(799, 1000)).toEqual(["share_count_unconfirmed"]);
    expect(unconfirmed(1251, 1000)).toEqual(["share_count_unconfirmed"]);
    expect(unconfirmed(799, 1)).toEqual(["share_count_unconfirmed"]);
    expect(unconfirmed(1251, 1)).toEqual(["share_count_unconfirmed"]);
  });

  it("marks a count unconfirmed when the statement has no capital table", () => {
    const read = readOne({ statements: [{ ...baseStatement, filedCapital: null }] });
    expect(read).toMatchObject({
      marketCap: centavos(1000000),
      flags: ["share_count_unconfirmed"],
    });
  });

  it("emits each flag once, in the vocabulary's order", () => {
    const read = readOne({
      companies: [
        listing(X, [
          ["XPTO3", "on"],
          ["XPTO4", "pn"],
        ]),
      ],
      statements: [{ ...baseStatement, filedCapital: null }],
      shareCounts: [shareCount("XPTO3", 1000), shareCount("XPTO4", 500)],
      candles: [candle("XPTO4", READING_DAY, "8.00", 420)],
    });
    expect(read.flags).toEqual(["priced_at_other_class", "share_count_unconfirmed"]);
  });

  it("emits no flag when there is no market cap", () => {
    const read = readOne({
      statements: [{ ...baseStatement, filedCapital: null }],
      candles: [],
    });
    expect(read).toMatchObject({ status: "no_price", flags: [] });
  });
});

describe("companyFundamentals: liquidity", () => {
  it("breaks a liquidity tie by ticker", () => {
    const read = readOne({
      companies: [
        listing(X, [
          ["XPTO4", "pn"],
          ["XPTO3", "on"],
        ]),
      ],
      statements: [{ ...baseStatement, filedCapital: filed([1000, 0], [1000, 0]) }],
      shareCounts: [shareCount("XPTO3", 1000), shareCount("XPTO4", 1000)],
      candles: [...baseCandles, candle("XPTO4", READING_DAY, "10.00", 420)],
    });
    expect(read.ticker).toBe("XPTO3");
  });

  it("reads the newest visible version of a session's candle and ignores other timeframes", () => {
    const restated = candle("XPTO3", READING_DAY, "10.00", 840, "2026-12-02T20:00:00.000Z");
    const original = candle("XPTO3", READING_DAY, "10.00", 4200, "2026-12-02T19:00:00.000Z");
    const unseen = candle("XPTO3", READING_DAY, "10.00", 42000, "2026-12-02T21:00:00.001Z");
    const intraday: Candle = { ...candle("XPTO3", READING_DAY, "10.00", 99999), timeframe: "60m" };
    const read = readOne({ candles: [unseen, original, restated, intraday] });
    expect(read.averageDailyTradedValue).toBe(20000);
  });

  it("averages over the sessions the window holds when the calendar has fewer than 42", () => {
    // 21 sessions, 2026-11-12 to 2026-12-02: 10.00 x 420 / 21 = 200.
    const result = computeCompanyFundamentals(
      {
        view: marketView(baseCandles, [], dailySessions("2026-11-12", READING_DAY)),
        companies: [baseListing],
        statements: [baseStatement],
        shareCounts: baseCounts,
        at: READING_AT,
      },
      provenanceBase,
    );
    expect(result.ok && result.value.companies[0]?.averageDailyTradedValue).toBe(20000);
  });

  it("reads at the newest session whose close is at or before `at`", () => {
    const result = run({ at: "2026-12-02T20:59:59.999Z" });
    expect(result.ok && result.value.session).toBe("2026-12-01");
    expect(result.ok && result.value.companies[0]?.status).toBe("no_price");
  });
});

describe("companyFundamentals: ratios and rounding", () => {
  it("rounds ratios half-even to six places from the exact values", () => {
    // 1234565 / 10000000 = 0.1234565: half-even keeps the even 6, half-up would give 0.123457.
    const read = readOne({
      statements: [
        {
          ...baseStatement,
          yearToDate: income("1234565"),
          balance: balance({ propertyPlantEquipment: "10000000" }),
          filedCapital: filed([1000000, 0], [0, 0]),
        },
      ],
      shareCounts: [shareCount("XPTO3", 1000000)],
    });
    expect(read.earningsYield).toBe("0.123456");
    expect(read.returnOnCapital).toBe("0.123456");
  });

  it("rounds money to centavos", () => {
    expect(
      readOne({ statements: [{ ...baseStatement, yearToDate: income("100.005") }] }).ebit,
    ).toBe(10001);
  });

  it("keeps a negative earnings yield but no EV/EBIT when EBIT is negative", () => {
    const read = readOne({ statements: [{ ...baseStatement, yearToDate: income("-100") }] });
    expect(read).toMatchObject({
      status: "computed",
      ebit: centavos(-10000),
      earningsYield: decimalString("-0.010000"),
      returnOnCapital: decimalString("-0.200000"),
      evToEbit: null,
    });
  });

  it("leaves earnings yield and EV/EBIT empty when enterprise value is not positive", () => {
    const read = readOne({
      statements: [
        {
          ...baseStatement,
          balance: balance({
            propertyPlantEquipment: "500",
            currentAssets: "10000",
            cash: "10000",
          }),
        },
      ],
    });
    expect(read).toMatchObject({
      enterpriseValue: centavos(0),
      earningsYield: null,
      evToEbit: null,
      returnOnCapital: decimalString("0.200000"),
    });
  });

  it("leaves return on capital empty when capital employed is not positive", () => {
    const read = readOne({
      statements: [
        {
          ...baseStatement,
          balance: balance({ currentLiabilities: "600", propertyPlantEquipment: "500" }),
        },
      ],
    });
    expect(read).toMatchObject({ capitalEmployed: centavos(-10000), returnOnCapital: null });
  });
});

describe("companyFundamentals: invalid input", () => {
  it("rejects an `at` before every session's close", () => {
    expect(run({ at: "2026-10-19T20:59:59.999Z" })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "at" },
    });
  });

  it("rejects a duplicate company", () => {
    expect(run({ companies: [baseListing, listing(X, [])] })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "companies[1].company" },
    });
  });

  it("rejects a ticker listed twice, across companies or within one", () => {
    expect(run({ companies: [baseListing, listing("other", [["XPTO3", "pn"]])] })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "companies[1].tickers[0].ticker" },
    });
    expect(
      run({
        companies: [
          listing(X, [
            ["XPTO3", "on"],
            ["XPTO3", "on"],
          ]),
        ],
      }),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "companies[0].tickers[1].ticker" },
    });
  });

  it("rejects a negative or fractional share count", () => {
    for (const shares of [-1, 1.5]) {
      expect(run({ shareCounts: [shareCount("XPTO3", shares)] })).toMatchObject({
        ok: false,
        error: { code: "invalid_input", path: "shareCounts[0].shares" },
      });
    }
  });

  it("rejects a negative or fractional filed count", () => {
    expect(
      run({ statements: [{ ...baseStatement, filedCapital: filed([1000, 0], [0, -1]) }] }),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "statements[0].filedCapital.pn.treasury" },
    });
    expect(
      run({ statements: [{ ...baseStatement, filedCapital: filed([10.5, 0], [0, 0]) }] }),
    ).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "statements[0].filedCapital.on.capital" },
    });
  });

  it("rejects two statements for the same company, form, period and version", () => {
    expect(
      run({ statements: [baseStatement, { ...baseStatement, asOf: READING_AT }] }),
    ).toMatchObject({ ok: false, error: { code: "invalid_input", path: "statements" } });
  });

  it("rejects a listed ticker's daily candle with a non-positive close or a bad traded quantity", () => {
    expect(run({ candles: [candle("XPTO3", READING_DAY, "0", 1)] })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.candles[0].close" },
    });
    expect(run({ candles: [candle("XPTO3", READING_DAY, "1", -1)] })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.candles[0].tradedQuantity" },
    });
  });

  it("rejects a structurally broken view", () => {
    const calendar = [
      ...dailySessions("2026-12-01", READING_DAY),
      ...dailySessions(READING_DAY, READING_DAY),
    ];
    const result = computeCompanyFundamentals(
      {
        view: marketView(baseCandles, [], calendar),
        companies: [baseListing],
        statements: [baseStatement],
        shareCounts: baseCounts,
        at: READING_AT,
      },
      provenanceBase,
    );
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.calendar" },
    });
  });
});
