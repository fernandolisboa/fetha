import { and, eq } from "drizzle-orm";
import type { DecimalString, Ticker } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { UserScopedRepository, type ScopedUser } from "@/lib/user-scoped-repository";

import type { PortfolioRef } from "./portfolios-repository";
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

// docs/adr/0091 "the import only ever writes to the user's real portfolio": a paper portfolio is
// credited by `creditPaperDistributions` instead, never by an import. This is the repository's
// own refusal, not just the action's: even a caller that resolved a paper `PortfolioRef` some
// other way can never insert through it.
export class NotRealPortfolioError extends Error {
  constructor() {
    super("cash entries can only be imported into the real portfolio");
    this.name = "NotRealPortfolioError";
  }
}

// User-scoped and portfolio-scoped, like `fills` (docs/adr/0091, docs/adr/0085): a re-import is
// idempotent on `(userId, importKey)`, never duplicated or overwritten. `portfolio` is always a
// ref the caller resolved through `PortfoliosRepository`, never a raw id.
export class CashEntriesRepository extends UserScopedRepository {
  constructor(
    db: Database,
    user: ScopedUser,
    private readonly portfolio: PortfolioRef,
  ) {
    super(db, user);
  }

  async list(): Promise<CashEntryRecord[]> {
    const rows = await this.db
      .select()
      .from(cashEntries)
      .where(
        and(eq(cashEntries.userId, this.userId), eq(cashEntries.portfolioId, this.portfolio.id)),
      );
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
    if (this.portfolio.kind !== "real") {
      throw new NotRealPortfolioError();
    }
    if (entries.length === 0) {
      return { inserted: 0 };
    }
    let inserted = 0;
    for (let start = 0; start < entries.length; start += INSERT_CHUNK) {
      const rows = await this.db
        .insert(cashEntries)
        .values(
          entries.slice(start, start + INSERT_CHUNK).map((entry) => ({
            ...entry,
            userId: this.userId,
            portfolioId: this.portfolio.id,
          })),
        )
        .onConflictDoNothing({ target: [cashEntries.userId, cashEntries.importKey] })
        .returning({ id: cashEntries.id });
      inserted += rows.length;
    }
    return { inserted };
  }
}
