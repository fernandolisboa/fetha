import { createHash } from "node:crypto";

import Decimal from "decimal.js";
import {
  decimalStringSchema,
  tickerSchema,
  type DecimalString,
  type Ticker,
} from "@fetha/contracts";

import type { CashEntryKind } from "../schema";

import type { Cell } from "./read-xlsx";

export interface ImportedCashEntry {
  ticker: Ticker;
  kind: CashEntryKind;
  creditedOn: string;
  quantity: number | null;
  amountPerShare: DecimalString | null;
  amountCentavos: number;
  institution: string;
  importKey: string;
}

export const movementSkipReasons = ["debit", "unsupported_movement"] as const;
export type MovementSkipReason = (typeof movementSkipReasons)[number];

export type ParseMovementResult =
  | { ok: true; entries: ImportedCashEntry[]; skipped: Record<MovementSkipReason, number> }
  | { ok: false; error: "missing_columns" }
  | { ok: false; error: "invalid_row"; row: number };

const COLUMNS = {
  entrySide: "entrada/saida",
  date: "data",
  movement: "movimentacao",
  product: "produto",
  institution: "instituicao",
  quantity: "quantidade",
  unitPrice: "preco unitario",
  amount: "valor da operacao",
} as const;

const REQUIRED: readonly (keyof typeof COLUMNS)[] = [
  "entrySide",
  "date",
  "movement",
  "product",
  "institution",
  "amount",
];

const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86_400_000;

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function text(cell: Cell | undefined): string {
  return cell ? cell.value.trim() : "";
}

function headerIndexes(row: Cell[]): Partial<Record<keyof typeof COLUMNS, number>> {
  const indexes: Partial<Record<keyof typeof COLUMNS, number>> = {};
  row.forEach((cell, index) => {
    const name = normalize(text(cell));
    for (const [key, header] of Object.entries(COLUMNS) as [keyof typeof COLUMNS, string][]) {
      if (name === header) {
        indexes[key] = index;
      }
    }
  });
  return indexes;
}

function parseSession(cell: Cell | undefined): string | null {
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

function ptBrNumber(value: string): string | null {
  const compact = value.replace(/R\$/g, "").replace(/\s/g, "");
  if (!/^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.test(compact)) {
    return null;
  }
  return compact.replace(/\./g, "").replace(",", ".");
}

function parseNumber(cell: Cell | undefined): Decimal | null {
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

// `Movimentação` is exactly one of these three (docs/adr/0091): every other
// value (trades, "Transferência - Liquidação", "- Transferido" variants,
// subscriptions, bonus shares) is `unsupported_movement`.
const MOVEMENT_KIND: Record<string, CashEntryKind> = {
  dividendo: "dividend",
  "juros sobre capital proprio": "jcp",
  rendimento: "income",
};

function parseEntrySide(value: string): "credit" | "debit" | null {
  const name = normalize(value);
  if (name === "credito") return "credit";
  if (name === "debito") return "debit";
  return null;
}

// `Produto` looks like "PETR4 - PETROLEO BRASILEIRO S.A. PETROBRAS"
// (docs/adr/0091): the ticker is the part before " - ".
function tickerOfProduct(value: string): string {
  const separator = value.indexOf(" - ");
  return (separator === -1 ? value : value.slice(0, separator)).trim().toUpperCase();
}

// docs/adr/0091: the B3 investor area's "Movimentação" export, columns found by header name like
// ADR-0021 item 7's own Negociação reader. Skipped rows are counted, never silently dropped.
export function parseMovementRows(rows: readonly Cell[][]): ParseMovementResult {
  const headerRow = rows.findIndex((row) => {
    const indexes = headerIndexes(row);
    return REQUIRED.every((key) => indexes[key] !== undefined);
  });
  if (headerRow === -1) {
    return { ok: false, error: "missing_columns" };
  }
  const columns = headerIndexes(rows[headerRow] ?? []) as Record<keyof typeof COLUMNS, number>;

  const entries: ImportedCashEntry[] = [];
  const skipped: Record<MovementSkipReason, number> = { debit: 0, unsupported_movement: 0 };
  const occurrences = new Map<string, number>();

  for (let index = headerRow + 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    if (row.every((cell) => text(cell ?? undefined) === "")) {
      continue;
    }
    const invalid = { ok: false as const, error: "invalid_row" as const, row: index + 1 };

    const entrySide = parseEntrySide(text(row[columns.entrySide]));
    if (entrySide === null) {
      return invalid;
    }
    if (entrySide === "debit") {
      skipped.debit += 1;
      continue;
    }

    const kind = MOVEMENT_KIND[normalize(text(row[columns.movement]))];
    if (kind === undefined) {
      skipped.unsupported_movement += 1;
      continue;
    }

    const creditedOn = parseSession(row[columns.date] ?? null);
    const rawTicker = tickerOfProduct(text(row[columns.product]));
    const parsedTicker = tickerSchema.safeParse(rawTicker);
    const amount = parseNumber(row[columns.amount]);
    const quantity = parseNumber(row[columns.quantity]);
    const unitPrice = parseNumber(row[columns.unitPrice]);
    const institution = text(row[columns.institution]);
    if (
      !creditedOn ||
      !parsedTicker.success ||
      !amount ||
      amount.isNegative() ||
      amount.isZero() ||
      (quantity !== null && (!quantity.isInteger() || quantity.isNegative())) ||
      (unitPrice !== null && unitPrice.isNegative())
    ) {
      return invalid;
    }

    const identity = JSON.stringify([
      creditedOn,
      kind,
      parsedTicker.data,
      normalize(institution),
      quantity?.toFixed(0) ?? null,
      amount.toFixed(2),
    ]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);

    entries.push({
      ticker: parsedTicker.data,
      kind,
      creditedOn,
      quantity: quantity?.toNumber() ?? null,
      amountPerShare: unitPrice ? decimalStringSchema.parse(unitPrice.toFixed()) : null,
      amountCentavos: amount.times(100).round().toNumber(),
      institution,
      importKey: createHash("sha256")
        .update(`${identity}#${String(occurrence)}`)
        .digest("hex"),
    });
  }

  entries.sort((a, b) => a.creditedOn.localeCompare(b.creditedOn));
  return { ok: true, entries, skipped };
}
