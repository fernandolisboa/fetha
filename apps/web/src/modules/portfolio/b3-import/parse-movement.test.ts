import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { parseMovementRows } from "./parse-movement";
import { readFirstSheet } from "./read-xlsx";

const fixture = new Uint8Array(
  readFileSync(path.join(import.meta.dirname, "fixtures", "movimentacao.xlsx")),
);

function rowsFromFixture() {
  const result = readFirstSheet(fixture);
  if (!result.ok) throw new Error("fixture did not read as xlsx");
  return result.rows;
}

describe("parseMovementRows", () => {
  it("imports the three credited kinds and skips transfers, JCP-transferido and debits", () => {
    const result = parseMovementRows(rowsFromFixture());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entries).toHaveLength(3);
    expect(result.skipped).toEqual({ debit: 1, unsupported_movement: 2 });

    const dividend = result.entries.find((entry) => entry.kind === "dividend");
    expect(dividend).toMatchObject({
      ticker: "PETR4",
      kind: "dividend",
      creditedOn: "2026-12-10",
      quantity: 100,
      amountPerShare: "0.47",
      amountCentavos: 4700,
      institution: "XP",
    });

    const jcp = result.entries.find((entry) => entry.kind === "jcp");
    expect(jcp).toMatchObject({ ticker: "ITUB4", amountCentavos: 1000 });

    const income = result.entries.find((entry) => entry.kind === "income");
    expect(income).toMatchObject({ ticker: "HGLG11", amountCentavos: 3510 });
  });

  it("re-parsing the same rows produces the same import keys (idempotent import)", () => {
    const first = parseMovementRows(rowsFromFixture());
    const second = parseMovementRows(rowsFromFixture());
    if (!first.ok || !second.ok) throw new Error("expected ok");
    expect(first.entries.map((entry) => entry.importKey)).toEqual(
      second.entries.map((entry) => entry.importKey),
    );
  });

  it("gives two occurrences of the same identity distinct import keys", () => {
    const base = [
      "Credito",
      "10/12/2026",
      "Dividendo",
      "PETR4 - PETROLEO BRASILEIRO S.A. PETROBRAS",
      "XP",
      "100",
      "0.47",
      "47.00",
    ];
    const rows = rowsFromFixture();
    const header = rows[0];
    if (!header) throw new Error("missing header");
    const toCells = (values: string[]) =>
      values.map((value) =>
        /^-?\d+(\.\d+)?$/.test(value) && value !== "100.00"
          ? { type: "number" as const, value }
          : { type: "string" as const, value },
      );
    const doubled = [header, toCells(base), toCells(base)];
    const result = parseMovementRows(doubled);
    if (!result.ok) throw new Error("expected ok");
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]?.importKey).not.toBe(result.entries[1]?.importKey);
  });

  it("returns missing_columns when the header is absent", () => {
    expect(parseMovementRows([[{ type: "string", value: "nope" }]])).toEqual({
      ok: false,
      error: "missing_columns",
    });
  });

  it("rejects a row with an unrecognized Entrada/Saída value", () => {
    const rows = rowsFromFixture();
    const header = rows[0];
    if (!header) throw new Error("missing header");
    const bad = [...(rows[1] ?? [])];
    bad[0] = { type: "string", value: "Transferência" };
    expect(parseMovementRows([header, bad])).toEqual({
      ok: false,
      error: "invalid_row",
      row: 2,
    });
  });

  it("skips blank rows", () => {
    const rows = rowsFromFixture();
    const header = rows[0];
    if (!header) throw new Error("missing header");
    const blank = header.map(() => null);
    const result = parseMovementRows([header, blank, rows[1] as never]);
    expect(result.ok).toBe(true);
  });
});
