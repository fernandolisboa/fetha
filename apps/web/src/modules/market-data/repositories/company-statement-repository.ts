import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";

import type { Database, Transaction } from "@/db/client";
import { companyStatements, cvmStatementFiles } from "../schema";

import type { CompanyStatement } from "../adapters/cvm/schema";

const CHUNK_SIZE = 500;

// A (cnpj, document, period end, version) is immutable once CVM publishes
// it, so a row already stored is left alone; returns how many rows were new.
export async function insertCompanyStatements(
  db: Database | Transaction,
  statements: readonly CompanyStatement[],
): Promise<number> {
  let inserted = 0;
  for (let start = 0; start < statements.length; start += CHUNK_SIZE) {
    const rows = await db
      .insert(companyStatements)
      .values(statements.slice(start, start + CHUNK_SIZE).map((statement) => ({ ...statement })))
      .onConflictDoNothing({
        target: [
          companyStatements.cnpj,
          companyStatements.document,
          companyStatements.periodEnd,
          companyStatements.version,
        ],
      })
      .returning({ cnpj: companyStatements.cnpj });
    inserted += rows.length;
  }
  return inserted;
}

export async function readCvmStatementFiles(
  db: Database,
  files: readonly string[],
): Promise<Map<string, string | null>> {
  if (files.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ file: cvmStatementFiles.file, lastModified: cvmStatementFiles.lastModified })
    .from(cvmStatementFiles)
    .where(inArray(cvmStatementFiles.file, [...files]));
  return new Map(rows.map((row) => [row.file, row.lastModified]));
}

export async function recordCvmStatementFile(
  db: Database | Transaction,
  file: string,
  lastModified: string | null,
): Promise<void> {
  await db
    .insert(cvmStatementFiles)
    .values({ file, lastModified })
    .onConflictDoUpdate({
      target: cvmStatementFiles.file,
      set: { lastModified, readAt: sql`now()` },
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
