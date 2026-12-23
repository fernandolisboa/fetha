import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { instrumentsTableSchema, parseInstrumentsRegistry } from "./parser";
import { instrumentsTable } from "./table-test-support";

function recorded(name: string) {
  const content = readFileSync(path.join(import.meta.dirname, "fixtures", `${name}.json`), "utf8");
  return instrumentsTableSchema.parse(JSON.parse(content));
}

const fixture = recorded("instruments-sample");

const OPTION_COLUMNS =
  "RptDt TckrSymb Asst ISIN XprtnDt OptnStyle ExrcPric OptnTp SctyCtgyNm PricFctr";

function optionRow(overrides: {
  ticker?: string;
  isin?: string | null;
  strike?: number;
  category?: string;
  priceFactor?: number | null;
}) {
  return [
    "2026-09-08T00:00:00",
    overrides.ticker ?? "PETRA1",
    "PETR4",
    overrides.isin === undefined ? "BRPETR4A1TF9" : overrides.isin,
    "2028-01-21T20:59:59",
    "AMER",
    overrides.strike ?? 43.94,
    "Call",
    overrides.category ?? "OPTION ON EQUITIES",
    overrides.priceFactor === undefined ? 1 : overrides.priceFactor,
  ];
}

const indexRow = (priceFactor: number | null) =>
  optionRow({ ticker: "IBOVA183", category: "OPTION ON INDEX", strike: 183000, priceFactor });

describe("parseInstrumentsRegistry", () => {
  it("parses call and put option series with underlying, strike, expiry, style and isin", () => {
    const { series } = parseInstrumentsRegistry(fixture);
    expect(series[0]).toEqual({
      ticker: "PETRA1",
      isin: "BRPETR4A1TF9",
      underlying: "PETR4",
      right: "call",
      strike: "43.94",
      expiry: "2028-01-21",
      style: "american",
      asOf: "2026-09-08",
      priceFactor: "1",
      settlementStyle: "physical",
    });
    expect(series[1]).toEqual({
      ticker: "PETRM1",
      isin: "BRPETR4M1T58",
      underlying: "PETR4",
      right: "put",
      strike: "43.94",
      expiry: "2028-01-21",
      style: "european",
      asOf: "2026-09-08",
      priceFactor: "1",
      settlementStyle: "physical",
    });
  });

  it("writes ExrcPric's JSON number as its exact decimal string", () => {
    const { series } = parseInstrumentsRegistry(fixture);
    const withComma = series.find((row) => row.ticker === "VALEA108");
    expect(withComma?.strike).toBe("106.24");
  });

  it("skips non-option rows (stocks)", () => {
    const { series } = parseInstrumentsRegistry(fixture);
    expect(series.every((row) => row.ticker !== "PETR4")).toBe(true);
    expect(series).toHaveLength(13);
  });

  it("skips a commodity option row out of scope (blank category, OPTIONS ON FUTURE) without throwing", () => {
    const { series } = parseInstrumentsRegistry(fixture);
    expect(series.some((row) => row.ticker === "BGIF27C034000")).toBe(false);
  });

  it("keeps the real IBOVA183 index option row", () => {
    const { series } = parseInstrumentsRegistry(fixture);
    const ibov = series.find((row) => row.ticker === "IBOVA183");
    expect(ibov).toMatchObject({
      underlying: "IBOV11",
      right: "call",
      strike: "183000",
      style: "european",
      priceFactor: "100",
      settlementStyle: "cash",
    });
  });

  it("returns an empty series array and zero skipped for a table with no rows", () => {
    expect(parseInstrumentsRegistry(instrumentsTable(OPTION_COLUMNS))).toEqual({
      series: [],
      listedShares: [],
      skipped: 0,
    });
  });

  it("throws if a required column is missing", () => {
    expect(() =>
      parseInstrumentsRegistry(instrumentsTable("TckrSymb Asst", ["PETR4", "PETR"])),
    ).toThrow(/RptDt/);
  });

  it("counts non-conforming in-scope rows as skipped instead of only logging them", () => {
    const { series, skipped } = parseInstrumentsRegistry(
      instrumentsTable(OPTION_COLUMNS, optionRow({ isin: null })),
    );
    expect(series).toEqual([]);
    expect(skipped).toBe(1);
  });

  it("drops a cash-settled (index-option) row with a null PricFctr instead of defaulting it to 1", () => {
    const { series, skipped } = parseInstrumentsRegistry(
      instrumentsTable(OPTION_COLUMNS, indexRow(null)),
    );
    expect(series).toEqual([]);
    expect(skipped).toBe(1);
  });

  it("drops a cash-settled row with a non-positive PricFctr instead of a wrong-sign factor", () => {
    const { series, skipped } = parseInstrumentsRegistry(
      instrumentsTable(OPTION_COLUMNS, indexRow(0)),
    );
    expect(series).toEqual([]);
    expect(skipped).toBe(1);
  });

  it("keeps the default factor of 1 for a physically-settled row with a null PricFctr", () => {
    const { series, skipped } = parseInstrumentsRegistry(
      instrumentsTable(OPTION_COLUMNS, optionRow({ priceFactor: null })),
    );
    expect(skipped).toBe(0);
    expect(series[0]?.priceFactor).toBe("1");
  });

  it("throws instead of silently returning a registry with more skips than the threshold allows", () => {
    const rows = Array.from({ length: 11 }, () => optionRow({ isin: null }));

    expect(() => parseInstrumentsRegistry(instrumentsTable(OPTION_COLUMNS, ...rows))).toThrow(
      /skipped/i,
    );
  });
});

describe("parseInstrumentsRegistry on B3's InstrumentsEquities table of 2026-12-23", () => {
  const parsed = parseInstrumentsRegistry(recorded("instruments-table-2026-12-23"));

  it("reads weekly and monthly PETR4 calls and puts and an IBOV index option", () => {
    expect(parsed.skipped).toBe(0);
    expect(
      parsed.series.map((row) => [
        row.ticker,
        row.underlying,
        row.right,
        row.strike,
        row.expiry,
        row.style,
        row.priceFactor,
        row.settlementStyle,
      ]),
    ).toEqual([
      ["PETRA359W1", "PETR4", "call", "33.66", "2027-01-08", "american", "1", "physical"],
      ["PETRM359W1", "PETR4", "put", "33.66", "2027-01-08", "european", "1", "physical"],
      ["PETRA359", "PETR4", "call", "33.69", "2027-01-15", "european", "1", "physical"],
      ["PETRM359", "PETR4", "put", "33.69", "2027-01-15", "european", "1", "physical"],
      ["IBOVB153", "IBOV11", "call", "153000", "2027-02-17", "european", "100", "cash"],
    ]);
    expect(new Set(parsed.series.map((row) => row.asOf))).toEqual(new Set(["2026-12-23"]));
  });

  it("reads the PETR4 share and the TAEE11 unit with their shares issued", () => {
    expect(parsed.listedShares).toEqual([
      { ticker: "PETR4", shareClass: "pn", shares: "5446501379", session: "2026-12-23" },
      { ticker: "TAEE11", shareClass: "unit", shares: "183273108", session: "2026-12-23" },
    ]);
  });
});

const CASH_COLUMNS =
  "RptDt TckrSymb Asst SgmtNm MktNm SctyCtgyNm ISIN XprtnDt OptnStyle ExrcPric OptnTp SpcfctnCd MktCptlstn PricFctr";

function cashRow(
  ticker: string,
  specification: string | null,
  shares: number | null,
  category = "SHARES",
  segment = "CASH",
  market = "EQUITY-CASH",
) {
  return [
    "2026-11-12T00:00:00",
    ticker,
    ticker.slice(0, 4),
    segment,
    market,
    category,
    `BR${ticker}XXX0`,
    null,
    null,
    null,
    null,
    specification,
    shares,
    null,
  ];
}

function registry(...rows: ReturnType<typeof cashRow>[]) {
  return instrumentsTable(CASH_COLUMNS, ...rows);
}

describe("parseInstrumentsRegistry listed shares", () => {
  it("reads the recorded sample's cash share rows with the shares issued per class", () => {
    const { listedShares, skipped } = parseInstrumentsRegistry(fixture);
    expect(skipped).toBe(0);
    expect(listedShares).toEqual([
      { ticker: "PETR4", shareClass: "pn", shares: "5446501379", session: "2026-09-08" },
      { ticker: "VALE3", shareClass: "on", shares: "4439159752", session: "2026-09-08" },
      { ticker: "ITUB4", shareClass: "pn", shares: "5409126215", session: "2026-09-08" },
      { ticker: "BBDC4", shareClass: "pn", shares: "5590117604", session: "2026-09-08" },
    ]);
  });

  it("classes a share by its specification's first token, a trailing asterisk allowed", () => {
    const { listedShares } = parseInstrumentsRegistry(
      registry(
        cashRow("ABCD3", "ON      N2", 100),
        cashRow("ABCD5", "PNA*    EDJ N1", 200),
        cashRow("ABCD6", "PNB", 200),
        cashRow("ABCD7", "PNC*", 300),
        cashRow("ABCD8", "PND*", 400),
        cashRow("ABCD4", "PN  EJ  N1", 500),
        cashRow("ABCD11", "UNT     N2", 600, "UNIT"),
      ),
    );
    expect(listedShares.map((row) => [row.ticker, row.shareClass, row.shares])).toEqual([
      ["ABCD3", "on", "100"],
      ["ABCD5", "pn", "200"],
      ["ABCD6", "pn", "200"],
      ["ABCD7", "pn", "300"],
      ["ABCD8", "pn", "400"],
      ["ABCD4", "pn", "500"],
      ["ABCD11", "unit", "600"],
    ]);
  });

  it("leaves out rows whose class and suffix disagree, other classes, segments or categories", () => {
    const parsed = parseInstrumentsRegistry(
      registry(
        cashRow("ABCD4", "ON      N2", 100),
        cashRow("ABCD3", "PN      N2", 100),
        cashRow("ABCD11", "ON      N2", 100, "UNIT"),
        cashRow("ABCD3", "UNT     N2", 100),
        cashRow("ABCD34", "DRN", 100, "BDR"),
        cashRow("ABCD3", "DIA", 100),
        cashRow("ABCD6", "PRB", 100),
        cashRow("ABCD3", "ON", 100, "SHARES", "EQUITY CALL"),
        cashRow("ABCD3", "ON", 100, "SHARES", "CASH", "EQUITY-DERIVATE"),
        cashRow("ABCD3", "ON", 100, "FUNDS"),
        cashRow("ABCD3", null, 100),
      ),
    );
    expect(parsed).toEqual({ series: [], listedShares: [], skipped: 0 });
  });

  it("leaves out a share whose count is not a positive whole number, without counting it skipped", () => {
    const parsed = parseInstrumentsRegistry(
      registry(
        cashRow("ABCD3", "ON", 0),
        cashRow("ABCE3", "ON", null),
        cashRow("ABCF3", "ON", 12.5),
        cashRow("ABCG3", "ON", -3),
        cashRow("ABCI3", "ON", 42),
      ),
    );
    expect(parsed.skipped).toBe(0);
    expect(parsed.listedShares).toEqual([
      { ticker: "ABCI3", shareClass: "on", shares: "42", session: "2026-11-12" },
    ]);
  });

  it("leaves out a count of exactly 1, the registry's placeholder for a capital it does not carry", () => {
    const parsed = parseInstrumentsRegistry(
      registry(cashRow("ABCD3", "ON", 1), cashRow("ABCF3", "ON", 2)),
    );
    expect(parsed.skipped).toBe(0);
    expect(parsed.listedShares).toEqual([
      { ticker: "ABCF3", shareClass: "on", shares: "2", session: "2026-11-12" },
    ]);
  });

  it("reads no listed share from a recording cut down to the option columns", () => {
    const parsed = parseInstrumentsRegistry(instrumentsTable(OPTION_COLUMNS, optionRow({})));
    expect(parsed.series).toHaveLength(1);
    expect(parsed.listedShares).toEqual([]);
  });
});
