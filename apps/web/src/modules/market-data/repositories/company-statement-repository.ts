import { and, asc, eq, gte, inArray, lt, lte, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

import type { Database, Transaction } from "@/db/client";
import { companyStatements, cvmStatementFiles } from "../schema";

import type { CompanyStatement } from "../adapters/cvm/schema";
import { STATEMENT_LINES_VERSION } from "../adapters/cvm/statements-parser";

const CHUNK_SIZE = 500;

// A reading's newest statement may sit up to 200 days behind it before it is
// stale, and its trailing twelve months reach a year further back than that
// statement's period end (docs/adr/0087); the rest is margin.
export const SNAPSHOT_STATEMENT_WINDOW_DAYS = 800;

// The columns lines version 2 added (docs/adr/0087): the only ones a row
// already stored may still receive.
const FILLABLE_COLUMNS = [
  "equityMethodIncomeQuarter",
  "equityMethodIncomeYearToDate",
  "nonControllingInterest",
  "longTermReceivables",
  "longTermInventories",
  "longTermBiologicalAssets",
  "investmentProperty",
  "intangibles",
  "goodwill",
  "filedOnCapital",
  "filedPnCapital",
  "filedOnTreasury",
  "filedPnTreasury",
] as const;
type FillableColumn = (typeof FILLABLE_COLUMNS)[number];

function excluded(column: PgColumn): SQL {
  return sql`excluded.${sql.identifier(column.name)}`;
}

const FILL_EMPTY_COLUMNS = Object.fromEntries(
  FILLABLE_COLUMNS.map((key) => {
    const column = companyStatements[key];
    return [key, sql`coalesce(${column}, ${excluded(column)})`];
  }),
) as Record<FillableColumn, SQL>;

const FILLS_AN_EMPTY_COLUMN = sql.join(
  FILLABLE_COLUMNS.map((key) => {
    const column = companyStatements[key];
    return sql`(${column} is null and ${excluded(column)} is not null)`;
  }),
  sql` or `,
);

// A (cnpj, form, period end, version) is immutable once CVM publishes it, so
// every figure a stored row holds keeps its value; a row read under an older
// lines version only receives the columns added since, while they are still
// empty. Returns how many rows were inserted or filled.
export async function insertCompanyStatements(
  db: Database | Transaction,
  statements: readonly CompanyStatement[],
): Promise<number> {
  let written = 0;
  for (let start = 0; start < statements.length; start += CHUNK_SIZE) {
    const rows = await db
      .insert(companyStatements)
      .values(statements.slice(start, start + CHUNK_SIZE).map((statement) => ({ ...statement })))
      .onConflictDoUpdate({
        target: [
          companyStatements.cnpj,
          companyStatements.form,
          companyStatements.periodEnd,
          companyStatements.version,
        ],
        set: FILL_EMPTY_COLUMNS,
        setWhere: FILLS_AN_EMPTY_COLUMN,
      })
      .returning({ cnpj: companyStatements.cnpj });
    written += rows.length;
  }
  return written;
}

export interface CvmStatementFileRead {
  lastModified: string | null;
  linesVersion: number;
}

export async function readCvmStatementFiles(
  db: Database,
  files: readonly string[],
): Promise<Map<string, CvmStatementFileRead>> {
  if (files.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      file: cvmStatementFiles.file,
      lastModified: cvmStatementFiles.lastModified,
      linesVersion: cvmStatementFiles.linesVersion,
    })
    .from(cvmStatementFiles)
    .where(inArray(cvmStatementFiles.file, [...files]));
  return new Map(
    rows.map((row) => [
      row.file,
      { lastModified: row.lastModified, linesVersion: row.linesVersion },
    ]),
  );
}

export function isReadAtCurrentLines(read: CvmStatementFileRead | undefined): boolean {
  return read !== undefined && read.linesVersion >= STATEMENT_LINES_VERSION;
}

export async function recordCvmStatementFile(
  db: Database | Transaction,
  file: string,
  lastModified: string | null,
): Promise<void> {
  await db
    .insert(cvmStatementFiles)
    .values({ file, lastModified, linesVersion: STATEMENT_LINES_VERSION })
    .onConflictDoUpdate({
      target: cvmStatementFiles.file,
      set: { lastModified, linesVersion: STATEMENT_LINES_VERSION, readAt: sql`now()` },
    });
}

// Every stored version of a company's statements delivered on or before
// `deliveredBy`; `fundamentalsAsOf` picks the one visible per period, and
// `trailingTwelveMonths` derives the figures (../fundamentals.ts).
export async function companyStatementsDeliveredBy(
  db: Database,
  cnpj: string,
  deliveredBy: string,
): Promise<CompanyStatement[]> {
  return db
    .select()
    .from(companyStatements)
    .where(and(eq(companyStatements.cnpj, cnpj), lte(companyStatements.deliveredOn, deliveredBy)))
    .orderBy(asc(companyStatements.periodEnd), asc(companyStatements.version));
}

// Every company's statements a reading at `session`'s close can see
// (delivered on an earlier day, docs/adr/0087) and still needs, in one read.
export async function companyStatementsForSnapshot(
  db: Database,
  session: string,
): Promise<CompanyStatement[]> {
  return db
    .select()
    .from(companyStatements)
    .where(
      and(
        lt(companyStatements.deliveredOn, session),
        gte(
          companyStatements.periodEnd,
          sql`${session}::date - ${SNAPSHOT_STATEMENT_WINDOW_DAYS}::integer`,
        ),
      ),
    )
    .orderBy(
      asc(companyStatements.cnpj),
      asc(companyStatements.periodEnd),
      asc(companyStatements.version),
    );
}
