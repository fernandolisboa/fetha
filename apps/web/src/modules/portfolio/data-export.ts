import { eq } from "drizzle-orm";

import type { DataExportTables } from "@/lib/data-export";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import {
  cashEntries,
  contemplatedOperations,
  fills,
  operations,
  portfolios,
  rebalanceProposals,
  rebalanceTargets,
  riskProfiles,
} from "./schema";

export class PortfolioDataExport extends UserScopedRepository {
  async tables(): Promise<DataExportTables> {
    const [
      ownPortfolios,
      contemplated,
      profiles,
      ownOperations,
      ownFills,
      ownCashEntries,
      ownTargets,
      ownProposals,
    ] = await Promise.all([
      this.db.select().from(portfolios).where(eq(portfolios.userId, this.userId)),
      this.db
        .select()
        .from(contemplatedOperations)
        .where(eq(contemplatedOperations.userId, this.userId)),
      this.db.select().from(riskProfiles).where(eq(riskProfiles.userId, this.userId)),
      this.db.select().from(operations).where(eq(operations.userId, this.userId)),
      this.db.select().from(fills).where(eq(fills.userId, this.userId)),
      this.db.select().from(cashEntries).where(eq(cashEntries.userId, this.userId)),
      this.db.select().from(rebalanceTargets).where(eq(rebalanceTargets.userId, this.userId)),
      this.db.select().from(rebalanceProposals).where(eq(rebalanceProposals.userId, this.userId)),
    ]);
    return {
      portfolios: ownPortfolios,
      contemplated_operations: contemplated,
      risk_profiles: profiles,
      operations: ownOperations,
      fills: ownFills,
      cash_entries: ownCashEntries,
      rebalance_targets: ownTargets,
      rebalance_proposals: ownProposals,
    };
  }
}
