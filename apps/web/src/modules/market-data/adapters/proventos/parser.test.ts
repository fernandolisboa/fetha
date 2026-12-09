import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { parseCashDividends } from "./parser";

function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf-8"));
}

describe("parseCashDividends", () => {
  it("decodes PETR3/PETR4 cash dividends and JCP from the real PETR fixture", () => {
    const { rows, malformed, skipped } = parseCashDividends("PETR", readFixture("petr.json"));
    expect(malformed).toBe(0);
    expect(skipped).toBe(0);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.ticker === "PETR3" || row.ticker === "PETR4")).toBe(true);
    expect(new Set(rows.map((row) => row.kind))).toEqual(new Set(["dividend", "jcp", "income"]));

    const example = rows.find(
      (row) => row.isin === "BRPETRACNPR6" && row.paymentDate === "2026-12-21",
    );
    expect(example).toEqual({
      ticker: "PETR4",
      isin: "BRPETRACNPR6",
      kind: "dividend",
      amountPerShare: "0.47156696000",
      lastComSession: "2026-08-21",
      paymentDate: "2026-12-21",
      approvedOn: "2026-08-06",
    });
  });

  it("decodes a FII unit (CT type) to the 11 ticker and skips its rights ISIN", () => {
    const { rows, malformed, skipped } = parseCashDividends("HGLG", readFixture("hglg.json"));
    expect(malformed).toBe(0);
    expect(rows.every((row) => row.ticker === "HGLG11")).toBe(true);
    expect(rows.every((row) => row.kind === "income")).toBe(true);
    // BRHGLGR26M17 is a rights ISIN alongside the fund quota's own BRHGLGCTF004
    // for the same announcement (docs/adr/0091): skipped, not kept twice.
    expect(skipped).toBeGreaterThan(0);
    expect(rows.some((row) => row.isin === "BRHGLGR26M17")).toBe(false);
  });

  it("decodes BBAS3 and skips its subscription-right ISINs (A04OR, A05OR)", () => {
    const { rows, malformed, skipped } = parseCashDividends("BBAS", readFixture("bbas.json"));
    expect(malformed).toBe(0);
    expect(rows.every((row) => row.ticker === "BBAS3")).toBe(true);
    expect(skipped).toBeGreaterThan(0);
    expect(rows.some((row) => row.isin.includes("A04OR") || row.isin.includes("A05OR"))).toBe(
      false,
    );
  });

  it("returns no rows for an unknown issuer's empty company", () => {
    expect(parseCashDividends("ZZZZ", [{ code: "", cashDividends: [] }])).toEqual({
      rows: [],
      malformed: 0,
      skipped: 0,
    });
  });

  it("decodes every ISIN decode table case", () => {
    const base = {
      label: "DIVIDENDO",
      rate: "1,00",
      lastDatePrior: "01/01/2026",
      paymentDate: "10/01/2026",
      approvedOn: "01/01/2026",
    };
    const company = {
      code: "TEST",
      cashDividends: [
        { ...base, isinCode: "BRTESTACNOR9" }, // AC + NOR -> 3
        { ...base, isinCode: "BRTESTACNPR6" }, // AC + NPR -> 4
        { ...base, isinCode: "BRTESTACNPA1" }, // AC + NPA -> 5
        { ...base, isinCode: "BRTESTACNPB2" }, // AC + NPB -> 6
        { ...base, isinCode: "BRTESTACNPC3" }, // AC + NPC -> 7
        { ...base, isinCode: "BRTESTACNPD4" }, // AC + NPD -> 8
        { ...base, isinCode: "BRTESTCDAM10" }, // CD (unit) -> 11
        { ...base, isinCode: "BRTESTCTF0045" }, // 13 chars: malformed length
      ],
    };
    const { rows, malformed, skipped } = parseCashDividends("TEST", [company]);
    expect(malformed).toBe(0);
    expect(skipped).toBe(1);
    expect(rows.map((row) => row.ticker).sort()).toEqual(
      ["TEST11", "TEST3", "TEST4", "TEST5", "TEST6", "TEST7", "TEST8"].sort(),
    );
  });

  it("counts an unrecognized label as malformed", () => {
    const company = {
      code: "TEST",
      cashDividends: [
        {
          isinCode: "BRTESTACNOR9",
          label: "BONIFICACAO",
          rate: "1,00",
          lastDatePrior: "01/01/2026",
          paymentDate: "",
          approvedOn: "01/01/2026",
        },
      ],
    };
    const { rows, malformed, skipped } = parseCashDividends("TEST", [company]);
    expect(rows).toEqual([]);
    expect(malformed).toBe(1);
    expect(skipped).toBe(0);
  });

  it("counts a non-numeric rate as malformed, never reading it as a value", () => {
    const company = {
      code: "TEST",
      cashDividends: [
        {
          isinCode: "BRTESTACNOR9",
          label: "DIVIDENDO",
          rate: "N/D",
          lastDatePrior: "01/01/2026",
          paymentDate: "",
          approvedOn: "01/01/2026",
        },
      ],
    };
    const { malformed } = parseCashDividends("TEST", [company]);
    expect(malformed).toBe(1);
  });

  it("reads an empty paymentDate as null, not malformed", () => {
    const company = {
      code: "TEST",
      cashDividends: [
        {
          isinCode: "BRTESTACNOR9",
          label: "RENDIMENTO",
          rate: "0,50",
          lastDatePrior: "01/01/2026",
          paymentDate: "",
          approvedOn: "01/01/2026",
        },
      ],
    };
    const { rows, malformed } = parseCashDividends("TEST", [company]);
    expect(malformed).toBe(0);
    expect(rows).toEqual([
      {
        ticker: "TEST3",
        isin: "BRTESTACNOR9",
        kind: "income",
        amountPerShare: "0.50",
        lastComSession: "2026-01-01",
        paymentDate: null,
        approvedOn: "2026-01-01",
      },
    ]);
  });

  it("counts an impossible calendar date as malformed", () => {
    const company = {
      code: "TEST",
      cashDividends: [
        {
          isinCode: "BRTESTACNOR9",
          label: "DIVIDENDO",
          rate: "1,00",
          lastDatePrior: "31/02/2026",
          paymentDate: "",
          approvedOn: "01/01/2026",
        },
      ],
    };
    const { malformed } = parseCashDividends("TEST", [company]);
    expect(malformed).toBe(1);
  });

  it("rejects a malformed payload", () => {
    expect(() => parseCashDividends("TEST", { not: "an array" })).toThrow();
  });
});
