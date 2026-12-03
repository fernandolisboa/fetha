import type { CompanyFundamentals } from "@fetha/engine";
import { arrayContains, max, sql } from "drizzle-orm";

import type { Database } from "@/db/client";

import { companyFundamentals } from "./schema";

export interface CompanyFundamentalsRow {
  cnpj: string;
  session: string;
  companyName: string | null;
  tickers: string[];
  reading: CompanyFundamentals;
  documentUrl: string | null;
}

export async function storedSnapshotSession(db: Database): Promise<string | null> {
  const [row] = await db
    .select({ session: max(companyFundamentals.session) })
    .from(companyFundamentals);
  return row?.session ?? null;
}

// Only the newest snapshot is kept, and it only moves forward (docs/adr/0087): a reader sees
// either last night's companies or tonight's, never a mix. The lock serializes a cron run and a
// manual one, whose delete-then-insert would otherwise collide on the primary key, and makes the
// session check here authoritative whatever the caller checked before.
export async function replaceCompanyFundamentals(
  db: Database,
  session: string,
  rows: readonly CompanyFundamentalsRow[],
): Promise<"replaced" | "superseded"> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('company_fundamentals'))`);
    const [stored] = await tx
      .select({ session: max(companyFundamentals.session) })
      .from(companyFundamentals);
    if (stored?.session && stored.session > session) {
      return "superseded";
    }
    await tx.delete(companyFundamentals);
    if (rows.length > 0) {
      await tx.insert(companyFundamentals).values([...rows]);
    }
    return "replaced";
  });
}

// A row as stored: its reading is whatever an engine wrote on some night, parsed by the reader.
export interface StoredCompanyFundamentalsRow {
  cnpj: string;
  session: string;
  companyName: string | null;
  tickers: string[];
  reading: unknown;
  documentUrl: string | null;
}

const storedColumns = {
  cnpj: companyFundamentals.cnpj,
  session: companyFundamentals.session,
  companyName: companyFundamentals.companyName,
  tickers: companyFundamentals.tickers,
  reading: companyFundamentals.reading,
  documentUrl: companyFundamentals.documentUrl,
};

export async function allCompanyFundamentals(
  db: Database,
): Promise<StoredCompanyFundamentalsRow[]> {
  return db.select(storedColumns).from(companyFundamentals);
}

export async function companyFundamentalsOfTicker(
  db: Database,
  ticker: string,
): Promise<StoredCompanyFundamentalsRow | null> {
  const [row] = await db
    .select(storedColumns)
    .from(companyFundamentals)
    .where(arrayContains(companyFundamentals.tickers, [ticker]))
    .limit(1);
  return row ?? null;
}
