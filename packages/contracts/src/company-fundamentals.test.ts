import { describe, expect, it } from "vitest";

import { companyFundamentalsSchema } from "./company-fundamentals";

const stored = {
  company: "11111111000101",
  sector: "other",
  status: "computed",
  ticker: "ALFA3",
  statement: {
    form: "quarterly",
    periodEnd: "2026-09-30",
    version: 1,
    basis: "consolidated",
    asOf: "2026-11-11T03:00:00.000Z",
  },
  ebit: 131000,
  marketCap: 1250000,
  enterpriseValue: 1450000,
  capitalEmployed: 640000,
  earningsYield: "0.090345",
  returnOnCapital: "0.204688",
  evToEbit: "11.068702",
  averageDailyTradedValue: 110000,
  flags: ["priced_at_other_class", "share_count_unconfirmed"],
};

const withoutFigures = {
  ...stored,
  status: "no_statement",
  ticker: null,
  statement: null,
  ebit: null,
  marketCap: null,
  enterpriseValue: null,
  capitalEmployed: null,
  earningsYield: null,
  returnOnCapital: null,
  evToEbit: null,
  averageDailyTradedValue: 0,
  flags: [],
};

describe("companyFundamentalsSchema", () => {
  it("parses a stored company reading back to the same value", () => {
    expect(companyFundamentalsSchema.parse(stored)).toEqual(stored);
    expect(companyFundamentalsSchema.parse(withoutFigures)).toEqual(withoutFigures);
  });

  it("tolerates a key written by a newer engine", () => {
    expect(companyFundamentalsSchema.parse({ ...stored, later: true })).toEqual(stored);
  });

  it.each([
    ["an unknown status", { status: "bankrupt" }],
    ["an unknown flag", { flags: ["made_up"] }],
    ["an unknown sector", { sector: "mining" }],
    ["fractional centavos", { marketCap: 1.5 }],
    ["a ratio that is not a decimal string", { earningsYield: 0.09 }],
    ["an unknown statement form", { statement: { ...stored.statement, form: "itr" } }],
    ["an unknown statement basis", { statement: { ...stored.statement, basis: "parent" } }],
    ["a malformed ticker", { ticker: "alfa3" }],
    ["a missing liquidity", { averageDailyTradedValue: undefined }],
  ])("rejects %s", (_name, change) => {
    expect(companyFundamentalsSchema.safeParse({ ...stored, ...change }).success).toBe(false);
  });
});
