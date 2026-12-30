import { createHash } from "node:crypto";

import {
  decimalStringSchema,
  tickerSchema,
  type DecimalString,
  type Ticker,
} from "@fetha/contracts";

import type { CashEntryKind } from "../schema";

import { headerIndexes, normalize, parseNumber, parseSession, text } from "./cells";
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

// `Movimentação` is exactly one of these four (docs/adr/0091): every other
// value (trades, "Transferência - Liquidação", "- Transferido" variants,
// subscriptions, bonus shares, "Fração em Ativos") is `unsupported_movement`.
const MOVEMENT_KIND: Record<string, CashEntryKind> = {
  dividendo: "dividend",
  "juros sobre capital proprio": "jcp",
  rendimento: "income",
  "leilao de fracao": "fraction",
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
// ADR-0021 item 7's own Negociação reader. `Movimentação` is classified first, like
// `parseNegotiationRows` classifies `Mercado` first: a row of a kind this table never imports
// (a trade, a transfer, a subscription) is skipped before `Entrada/Saída` is even read, so a
// malformed value in an irrelevant column of an already-skipped row never fails the whole
// import. Skipped rows are counted, never silently dropped.
export function parseMovementRows(rows: readonly Cell[][]): ParseMovementResult {
  const headerRow = rows.findIndex((row) => {
    const indexes = headerIndexes(row, COLUMNS);
    return REQUIRED.every((key) => indexes[key] !== undefined);
  });
  if (headerRow === -1) {
    return { ok: false, error: "missing_columns" };
  }
  const columns = headerIndexes(rows[headerRow] ?? [], COLUMNS) as Record<
    keyof typeof COLUMNS,
    number
  >;

  const entries: ImportedCashEntry[] = [];
  const skipped: Record<MovementSkipReason, number> = { debit: 0, unsupported_movement: 0 };
  const occurrences = new Map<string, number>();

  for (let index = headerRow + 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    if (row.every((cell) => text(cell ?? undefined) === "")) {
      continue;
    }
    const invalid = { ok: false as const, error: "invalid_row" as const, row: index + 1 };

    const kind = MOVEMENT_KIND[normalize(text(row[columns.movement]))];
    if (kind === undefined) {
      skipped.unsupported_movement += 1;
      continue;
    }

    const entrySide = parseEntrySide(text(row[columns.entrySide]));
    if (entrySide === null) {
      return invalid;
    }
    if (entrySide === "debit") {
      skipped.debit += 1;
      continue;
    }

    const creditedOn = parseSession(row[columns.date] ?? null);
    const rawTicker = tickerOfProduct(text(row[columns.product]));
    const parsedTicker = tickerSchema.safeParse(rawTicker);
    const amount = parseNumber(row[columns.amount]);
    const quantity = parseNumber(row[columns.quantity]);
    const unitPrice = parseNumber(row[columns.unitPrice]);
    const institution = text(row[columns.institution]);
    const amountCentavos = amount?.times(100).round().toNumber();
    if (
      !creditedOn ||
      !parsedTicker.success ||
      !amount ||
      amount.isNegative() ||
      amountCentavos === undefined ||
      amountCentavos <= 0 ||
      (quantity !== null &&
        ((kind !== "fraction" && !quantity.isInteger()) || !quantity.isPositive())) ||
      (unitPrice !== null && unitPrice.isNegative())
    ) {
      return invalid;
    }

    const identity = JSON.stringify([
      creditedOn,
      kind,
      parsedTicker.data,
      normalize(institution),
      quantity?.toFixed() ?? null,
      amount.toFixed(2),
    ]);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);

    entries.push({
      ticker: parsedTicker.data,
      kind,
      creditedOn,
      // The column holds whole shares; the exact fraction stays in the identity above.
      quantity: quantity?.isInteger() ? quantity.toNumber() : null,
      amountPerShare: unitPrice ? decimalStringSchema.parse(unitPrice.toFixed()) : null,
      amountCentavos,
      institution,
      importKey: createHash("sha256")
        .update(`${identity}#${String(occurrence)}`)
        .digest("hex"),
    });
  }

  entries.sort((a, b) => a.creditedOn.localeCompare(b.creditedOn));
  return { ok: true, entries, skipped };
}
