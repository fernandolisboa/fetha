import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { parseInstrumentsRegistry } from "./parser";

const fixture = readFileSync(path.join(import.meta.dirname, "fixtures", "instruments-sample.csv"), {
  encoding: "latin1",
});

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

  it("converts the comma decimal separator in ExrcPric to a dot", () => {
    const { series } = parseInstrumentsRegistry(fixture);
    const withComma = series.find((row) => row.ticker === "VALEA108");
    expect(withComma?.strike).toBe("106.24");
  });

  it("skips non-option rows (stocks) and the leading status line", () => {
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

  it("returns an empty series array and zero skipped for a status + header only file", () => {
    const [status, header] = fixture.split("\n");
    expect(parseInstrumentsRegistry(`${status ?? ""}\n${header ?? ""}`)).toEqual({
      series: [],
      listedShares: [],
      skipped: 0,
    });
  });

  it("throws if a required column is missing", () => {
    expect(() =>
      parseInstrumentsRegistry("Status do Arquivo: Final\nTckrSymb;Asst\nPETR4;PETR"),
    ).toThrow(/RptDt/);
  });

  it("counts non-conforming in-scope rows as skipped instead of only logging them", () => {
    const header = "RptDt;TckrSymb;Asst;ISIN;XprtnDt;OptnStyle;ExrcPric;OptnTp;SctyCtgyNm";
    const missingIsin = "2026-09-08;ZZZW1;ZZZ3;;2026-10-16;AMER;5,00;Call;OPTION ON EQUITIES";
    const content = ["Status do Arquivo: Final", header, missingIsin].join("\n");

    const { series, skipped } = parseInstrumentsRegistry(content);
    expect(series).toEqual([]);
    expect(skipped).toBe(1);
  });

  it("drops a cash-settled (index-option) row with a blank PricFctr instead of defaulting it to 1", () => {
    const header = "RptDt;TckrSymb;Asst;ISIN;XprtnDt;OptnStyle;ExrcPric;OptnTp;SctyCtgyNm;PricFctr";
    const blankFactor =
      "2026-09-08;IBOVA183;IBOV11;BRIBOV9A0WC1;2027-01-13;EURO;183000;Call;OPTION ON INDEX;";
    const content = ["Status do Arquivo: Final", header, blankFactor].join("\n");

    const { series, skipped } = parseInstrumentsRegistry(content);
    expect(series).toEqual([]);
    expect(skipped).toBe(1);
  });

  it("drops a cash-settled row with a non-positive PricFctr instead of a wrong-sign factor", () => {
    const header = "RptDt;TckrSymb;Asst;ISIN;XprtnDt;OptnStyle;ExrcPric;OptnTp;SctyCtgyNm;PricFctr";
    const zeroFactor =
      "2026-09-08;IBOVA183;IBOV11;BRIBOV9A0WC1;2027-01-13;EURO;183000;Call;OPTION ON INDEX;0";
    const content = ["Status do Arquivo: Final", header, zeroFactor].join("\n");

    const { series, skipped } = parseInstrumentsRegistry(content);
    expect(series).toEqual([]);
    expect(skipped).toBe(1);
  });

  it("keeps the default factor of 1 for a physically-settled row with no PricFctr column at all", () => {
    const header = "RptDt;TckrSymb;Asst;ISIN;XprtnDt;OptnStyle;ExrcPric;OptnTp;SctyCtgyNm";
    const equityRow =
      "2026-09-08;PETRA1;PETR4;BRPETR4A1TF9;2028-01-21;AMER;43,94;Call;OPTION ON EQUITIES";
    const content = ["Status do Arquivo: Final", header, equityRow].join("\n");

    const { series, skipped } = parseInstrumentsRegistry(content);
    expect(skipped).toBe(0);
    expect(series[0]?.priceFactor).toBe("1");
  });

  it("throws instead of silently returning a registry with more skips than the threshold allows", () => {
    const header = "RptDt;TckrSymb;Asst;ISIN;XprtnDt;OptnStyle;ExrcPric;OptnTp;SctyCtgyNm";
    const missingIsin = "2026-09-08;ZZZW1;ZZZ3;;2026-10-16;AMER;5,00;Call;OPTION ON EQUITIES";
    const rows = Array.from({ length: 11 }, () => missingIsin);
    const content = ["Status do Arquivo: Final", header, ...rows].join("\n");

    expect(() => parseInstrumentsRegistry(content)).toThrow(/skipped/i);
  });
});

const CASH_HEADER =
  "RptDt;TckrSymb;Asst;SgmtNm;MktNm;SctyCtgyNm;ISIN;XprtnDt;OptnStyle;ExrcPric;OptnTp;SpcfctnCd;MktCptlstn";

function cashRow(
  ticker: string,
  specification: string,
  shares: string,
  category = "SHARES",
  segment = "CASH",
  market = "EQUITY-CASH",
): string {
  return `2026-11-12;${ticker};${ticker.slice(0, 4)};${segment};${market};${category};BR${ticker}XXX0;;;;;${specification};${shares}`;
}

function registry(...rows: string[]): string {
  return ["Status do Arquivo: Parcial", CASH_HEADER, ...rows].join("\r\n");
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
        cashRow("ABCD3", "ON      N2", "100"),
        cashRow("ABCD5", "PNA*    EDJ N1", "200"),
        cashRow("ABCD6", "PNB", "200"),
        cashRow("ABCD7", "PNC*", "300"),
        cashRow("ABCD8", "PND*", "400"),
        cashRow("ABCD4", "PN  EJ  N1", "500"),
        cashRow("ABCD11", "UNT     N2", "600", "UNIT"),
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
        cashRow("ABCD4", "ON      N2", "100"),
        cashRow("ABCD3", "PN      N2", "100"),
        cashRow("ABCD11", "ON      N2", "100", "UNIT"),
        cashRow("ABCD3", "UNT     N2", "100"),
        cashRow("ABCD34", "DRN", "100", "BDR"),
        cashRow("ABCD3", "DIA", "100"),
        cashRow("ABCD6", "PRB", "100"),
        cashRow("ABCD3", "ON", "100", "SHARES", "EQUITY CALL"),
        cashRow("ABCD3", "ON", "100", "SHARES", "CASH", "EQUITY-DERIVATE"),
        cashRow("ABCD3", "ON", "100", "FUNDS"),
        cashRow("ABCD3", "", "100"),
      ),
    );
    expect(parsed).toEqual({ series: [], listedShares: [], skipped: 0 });
  });

  it("leaves out a share whose count is not a positive whole number, without counting it skipped", () => {
    const parsed = parseInstrumentsRegistry(
      registry(
        cashRow("ABCD3", "ON", "0"),
        cashRow("ABCE3", "ON", ""),
        cashRow("ABCF3", "ON", "12,5"),
        cashRow("ABCG3", "ON", "-3"),
        cashRow("ABCH3", "ON", "000"),
        cashRow("ABCI3", "ON", "0042"),
      ),
    );
    expect(parsed.skipped).toBe(0);
    expect(parsed.listedShares).toEqual([
      { ticker: "ABCI3", shareClass: "on", shares: "42", session: "2026-11-12" },
    ]);
  });

  it("leaves out a count of exactly 1, the registry's placeholder for a capital it does not carry", () => {
    const parsed = parseInstrumentsRegistry(
      registry(
        cashRow("ABCD3", "ON", "1"),
        cashRow("ABCE3", "ON", "0001"),
        cashRow("ABCF3", "ON", "2"),
      ),
    );
    expect(parsed.skipped).toBe(0);
    expect(parsed.listedShares).toEqual([
      { ticker: "ABCF3", shareClass: "on", shares: "2", session: "2026-11-12" },
    ]);
  });

  it("reads no listed share from a recording cut down to the option columns", () => {
    const header = "RptDt;TckrSymb;Asst;SctyCtgyNm;XprtnDt;ISIN;OptnTp;ExrcPric;OptnStyle;PricFctr";
    const option =
      "2026-09-08;PETRA1;PETR4;OPTION ON EQUITIES;2028-01-21;BRPETR4A1TF9;Call;43,94;AMER;1";
    const parsed = parseInstrumentsRegistry(
      ["Status do Arquivo: Final", header, option].join("\n"),
    );
    expect(parsed.series).toHaveLength(1);
    expect(parsed.listedShares).toEqual([]);
  });
});
