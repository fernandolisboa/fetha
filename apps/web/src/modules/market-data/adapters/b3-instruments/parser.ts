import { z } from "zod";

import type { ListedShareClass } from "../../schema";

import type { InstrumentOptionSeries, ListedShare } from "./schema";
import { instrumentOptionSeriesSchema, listedShareSchema } from "./schema";

const CALL_OPTION_TYPE = "Call";
const PUT_OPTION_TYPE = "Put";

// ADR-0063: only the registry's own index-option category is cash-settled; every other
// in-scope category (equity, BDR, ETF) settles physically, the pre-existing behaviour.
const CASH_SETTLED_CATEGORY = "OPTION ON INDEX";

const DEFAULT_PRICE_FACTOR = "1";

// The registry also lists ~7,400 commodity/FX option rows (SctyCtgyNm blank,
// MktNm "OPTIONS ON FUTURE"/"OPTIONS ON SPOT", e.g. BGIF27C034000) whose
// tickers don't fit tickerSchema; this ticket only covers equities, BDRs,
// ETFs and their options, so anything outside these categories is out of
// scope and dropped before validation, not a parse failure.
const IN_SCOPE_CATEGORIES = new Set([
  "SHARES",
  "BDR",
  "ETF EQUITIES",
  "ETF FOREIGN INDEX",
  "OPTION ON EQUITIES",
  "OPTION ON INDEX",
]);

// An in-scope option row that fails validation (missing required field or a
// value the schema rejects) is a data-quality problem the file itself
// caused, not something this parser can repair; a handful is an
// occasional oddity worth a warning, but a registry with more than this
// many is more likely malformed or shifted than merely noisy, so the whole
// fetch fails loudly instead of silently persisting a partial file.
const MAX_SKIPPED_ROWS = 10;

export interface ParsedInstrumentsRegistry {
  series: InstrumentOptionSeries[];
  listedShares: ListedShare[];
  skipped: number;
}

const LISTED_SHARE_COLUMNS = ["SgmtNm", "MktNm", "SpcfctnCd", "MktCptlstn"] as const;
const LISTED_SHARE_CATEGORIES = new Set(["SHARES", "UNIT"]);

// The specification's first token names the share type; the ticker's
// numeric suffix must agree with it, which drops subscription rights,
// receipts and the odd registry row whose two disagree (docs/adr/0087).
const SHARE_CLASS_OF_TOKEN: ReadonlyMap<string, ListedShareClass> = new Map([
  ["ON", "on"],
  ["PN", "pn"],
  ["PNA", "pn"],
  ["PNB", "pn"],
  ["PNC", "pn"],
  ["PND", "pn"],
  ["UNT", "unit"],
]);
const SUFFIXES_OF_CLASS: Readonly<Record<ListedShareClass, ReadonlySet<string>>> = {
  on: new Set(["3"]),
  pn: new Set(["4", "5", "6", "7", "8"]),
  unit: new Set(["11"]),
};

// The registry's count for a capital it does not carry: shells and untraded
// shares (docs/adr/0087).
const REGISTRY_PLACEHOLDER_COUNT = "1";

interface ListedShareColumns {
  segment: number;
  market: number;
  specification: number;
  shares: number;
}

function listedShareColumns(columns: readonly string[]): ListedShareColumns | null {
  const indexes = LISTED_SHARE_COLUMNS.map((name) => columns.indexOf(name));
  const [segment = -1, market = -1, specification = -1, shares = -1] = indexes;
  return indexes.includes(-1) ? null : { segment, market, specification, shares };
}

// Not a listed share is not a parse failure: the registry lists thousands of
// cash rows (funds, BDRs, rights) this never reads, so a row that does not
// fit is simply not one.
function listedShareOf(
  fields: readonly string[],
  columns: ListedShareColumns,
  category: string,
  ticker: string,
  session: string,
): ListedShare | null {
  if (
    fields[columns.segment] !== "CASH" ||
    fields[columns.market] !== "EQUITY-CASH" ||
    !LISTED_SHARE_CATEGORIES.has(category)
  ) {
    return null;
  }
  const token = (fields[columns.specification]?.split(/\s+/)[0] ?? "").replace(/\*$/, "");
  const shareClass = SHARE_CLASS_OF_TOKEN.get(token);
  const suffix = /^[A-Z0-9]{4}(\d{1,2})$/.exec(ticker)?.[1];
  if (!shareClass || suffix === undefined || !SUFFIXES_OF_CLASS[shareClass].has(suffix)) {
    return null;
  }
  const parsed = listedShareSchema.safeParse({
    ticker,
    shareClass,
    shares: fields[columns.shares],
    session,
  });
  return parsed.success && parsed.data.shares !== REGISTRY_PLACEHOLDER_COUNT ? parsed.data : null;
}

function styleFrom(optionStyle: string): "american" | "european" | null {
  if (optionStyle === "AMER") return "american";
  if (optionStyle === "EURO") return "european";
  return null;
}

function rightFrom(optionType: string): "call" | "put" | null {
  if (optionType === CALL_OPTION_TYPE) return "call";
  if (optionType === PUT_OPTION_TYPE) return "put";
  return null;
}

type Cell = string | number | boolean | null;

function isCell(value: unknown): value is Cell {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

// One check over the whole table, not a schema per cell: a changed cell shape would otherwise
// raise an issue for each of two million cells and exhaust the route's memory.
function isCellTable(value: unknown): value is Cell[][] {
  return Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isCell));
}

export const instrumentsTableSchema = z.object({
  columns: z.array(z.object({ name: z.string() })),
  values: z.custom<Cell[][]>(isCellTable, "instruments registry has an unreadable row"),
});
export type InstrumentsTable = z.infer<typeof instrumentsTableSchema>;

const DATE_COLUMNS = ["RptDt", "XprtnDt"];

export function columnIndex(table: InstrumentsTable, name: string): number {
  const index = table.columns.findIndex((column) => column.name === name);
  if (index === -1) {
    throw new Error(`instruments registry missing column "${name}"`);
  }
  return index;
}

function textRows(table: InstrumentsTable): string[][] {
  const dates = new Set(
    table.columns.flatMap((column, index) => (DATE_COLUMNS.includes(column.name) ? [index] : [])),
  );
  return table.values.map((row) =>
    row.map((cell, index) => {
      const text = cell === null ? "" : String(cell).trim();
      return dates.has(index) ? text.slice(0, 10) : text;
    }),
  );
}

// B3's instruments registry as its `InstrumentsEquities` table (docs/adr/0017, 2026-12-23
// addendum): positional rows under named columns. Only option rows (`OptnTp` "Call"/"Put") and
// cash shares carry what we need; candles come from COTAHIST instead.
export function parseInstrumentsRegistry(table: InstrumentsTable): ParsedInstrumentsRegistry {
  const indexOf = (name: string) => columnIndex(table, name);
  const columns = table.columns.map((column) => column.name);

  const reportDateIndex = indexOf("RptDt");
  const tickerIndex = indexOf("TckrSymb");
  const isinIndex = indexOf("ISIN");
  const underlyingIndex = indexOf("Asst");
  const expiryIndex = indexOf("XprtnDt");
  const styleIndex = indexOf("OptnStyle");
  const strikeIndex = indexOf("ExrcPric");
  const optionTypeIndex = indexOf("OptnTp");
  const categoryIndex = indexOf("SctyCtgyNm");
  const priceFactorIndex = indexOf("PricFctr");
  // The e2e recordings are cut down to the option columns, so a registry
  // without these simply lists no shares.
  const shareColumns = listedShareColumns(columns);

  const series: InstrumentOptionSeries[] = [];
  const listedShares: ListedShare[] = [];
  let skipped = 0;
  for (const fields of textRows(table)) {
    const category = fields[categoryIndex] ?? "";
    const listedShare =
      shareColumns &&
      listedShareOf(
        fields,
        shareColumns,
        category,
        fields[tickerIndex] ?? "",
        fields[reportDateIndex] ?? "",
      );
    if (listedShare) {
      listedShares.push(listedShare);
      continue;
    }
    if (!IN_SCOPE_CATEGORIES.has(category)) {
      continue;
    }
    const right = rightFrom(fields[optionTypeIndex] ?? "");
    if (!right) {
      continue;
    }
    const style = styleFrom(fields[styleIndex] ?? "");
    const expiry = fields[expiryIndex];
    const rawStrike = fields[strikeIndex];
    const isin = fields[isinIndex];
    if (!style || !expiry || !rawStrike || !isin) {
      skipped += 1;
      continue;
    }
    const rawPriceFactor = fields[priceFactorIndex];
    const isCashSettled = category === CASH_SETTLED_CATEGORY;
    // A cash-settled series' `PricFctr` is never defaulted (CLAUDE.md "never JavaScript number
    // for money"-adjacent invariant, ADR-0062): a blank, unparsable or non-positive factor on an
    // `OPTION ON INDEX` row would otherwise silently settle at 1/100th of the correct cash flow,
    // so the row is dropped as non-conforming instead, the same way a missing strike already is.
    if (isCashSettled && !rawPriceFactor) {
      skipped += 1;
      continue;
    }
    const priceFactor = rawPriceFactor || DEFAULT_PRICE_FACTOR;
    try {
      series.push(
        instrumentOptionSeriesSchema.parse({
          ticker: fields[tickerIndex],
          isin,
          underlying: fields[underlyingIndex],
          right,
          strike: rawStrike,
          expiry,
          style,
          asOf: fields[reportDateIndex],
          priceFactor,
          settlementStyle: category === CASH_SETTLED_CATEGORY ? "cash" : "physical",
        }),
      );
    } catch (error) {
      if (error instanceof z.ZodError) {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }
  if (skipped > MAX_SKIPPED_ROWS) {
    throw new Error(
      `instruments registry: skipped ${String(skipped)} non-conforming in-scope row(s), ` +
        `more than the ${String(MAX_SKIPPED_ROWS)} allowed`,
    );
  }
  if (skipped > 0) {
    console.warn(`instruments registry: skipped ${String(skipped)} non-conforming row(s)`);
  }
  return { series, listedShares, skipped };
}
