import Decimal from "decimal.js";
import type { SessionDate } from "@fetha/contracts";

import type { Cell } from "./read-xlsx";

// Shared by every B3 investor-area ".xlsx" reader (Negociação, Movimentação, docs/adr/0021 item
// 7, docs/adr/0091): header lookup by normalized name, pt-BR number parsing, and the Excel
// serial-date / dd/mm/yyyy text-cell date reader.

// Excel's day zero for serial dates (the 1900 leap-year bug makes it
// 1899-12-30 for every date after February 1900).
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86_400_000;

export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function text(cell: Cell | undefined): string {
  return cell ? cell.value.trim() : "";
}

export function headerIndexes<K extends string>(
  row: Cell[],
  columns: Record<K, string>,
): Partial<Record<K, number>> {
  const indexes: Partial<Record<K, number>> = {};
  row.forEach((cell, index) => {
    const name = normalize(text(cell));
    for (const [key, header] of Object.entries(columns) as [K, string][]) {
      if (name === header) {
        indexes[key] = index;
      }
    }
  });
  return indexes;
}

export function parseSession(cell: Cell | undefined): SessionDate | null {
  if (!cell) {
    return null;
  }
  if (cell.type === "number") {
    const serial = Number(cell.value);
    if (!Number.isInteger(serial) || serial <= 0) {
      return null;
    }
    return new Date(EXCEL_EPOCH_MS + serial * MS_PER_DAY).toISOString().slice(0, 10);
  }
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cell.value.trim());
  if (!match) {
    return null;
  }
  const [, day = "", month = "", year = ""] = match;
  const iso = `${year}-${month}-${day}`;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : null;
}

// Text cells use pt-BR separators; a "." is only ever a thousands separator,
// so "0.35" (a dot-decimal text cell) is refused rather than read as 35.
export function ptBrNumber(value: string): string | null {
  const compact = value.replace(/R\$/g, "").replace(/\s/g, "");
  if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(compact)) {
    return null;
  }
  return compact.replace(/\./g, "").replace(",", ".");
}

export function parseNumber(cell: Cell | undefined): Decimal | null {
  if (!cell) {
    return null;
  }
  const raw = cell.type === "number" ? cell.value : ptBrNumber(cell.value);
  if (raw === null) {
    return null;
  }
  try {
    const value = new Decimal(raw);
    return value.isFinite() ? value : null;
  } catch {
    return null;
  }
}
