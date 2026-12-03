import type { CompanyFundamentals } from "@fetha/engine";
import { max, sql } from "drizzle-orm";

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
