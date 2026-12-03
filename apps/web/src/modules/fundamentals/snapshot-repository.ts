import type { CompanyFundamentals } from "@fetha/engine";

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

// Only the newest snapshot is kept (docs/adr/0087): a reader sees either last night's companies
// or tonight's, never a mix.
export async function replaceCompanyFundamentals(
  db: Database,
  rows: readonly CompanyFundamentalsRow[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(companyFundamentals);
    if (rows.length > 0) {
      await tx.insert(companyFundamentals).values([...rows]);
    }
  });
}
