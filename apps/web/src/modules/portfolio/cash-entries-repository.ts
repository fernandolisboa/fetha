import { eq } from "drizzle-orm";
import type { DecimalString, Ticker } from "@fetha/contracts";

import { UserScopedRepository } from "@/lib/user-scoped-repository";

import { cashEntries, type CashEntryKind } from "./schema";

export interface NewCashEntry {
  ticker: Ticker;
  kind: CashEntryKind;
  creditedOn: string;
  quantity: number | null;
  amountPerShare: DecimalString | null;
  amountCentavos: number;
  institution: string;
  importKey: string;
}

export interface CashEntryRecord extends NewCashEntry {
  id: string;
}

const INSERT_CHUNK = 1000;

// User-scoped, like `fills` (docs/adr/0091): a re-import is idempotent on
// `(userId, importKey)`, never duplicated or overwritten.
export class CashEntriesRepository extends UserScopedRepository {
  async list(): Promise<CashEntryRecord[]> {
    const rows = await this.db
      .select()
      .from(cashEntries)
      .where(eq(cashEntries.userId, this.userId));
    return rows.map((row) => ({
      id: row.id,
      ticker: row.ticker,
      kind: row.kind,
      creditedOn: row.creditedOn,
      quantity: row.quantity,
      amountPerShare: row.amountPerShare as DecimalString | null,
      amountCentavos: row.amountCentavos,
      institution: row.institution,
      importKey: row.importKey,
    }));
  }

  async insertMany(entries: readonly NewCashEntry[]): Promise<{ inserted: number }> {
    if (entries.length === 0) {
      return { inserted: 0 };
    }
    let inserted = 0;
    for (let start = 0; start < entries.length; start += INSERT_CHUNK) {
      const rows = await this.db
        .insert(cashEntries)
        .values(
          entries
            .slice(start, start + INSERT_CHUNK)
            .map((entry) => ({ ...entry, userId: this.userId })),
        )
        .onConflictDoNothing({ target: [cashEntries.userId, cashEntries.importKey] })
        .returning({ id: cashEntries.id });
      inserted += rows.length;
    }
    return { inserted };
  }
}
