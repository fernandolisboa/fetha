import { and, eq, inArray, isNull } from "drizzle-orm";

import type { Database } from "@/db/client";
import { UserScopedRepository, type ScopedUser } from "@/lib/user-scoped-repository";

import type { PortfolioRef } from "./portfolios-repository";
import { fillImportLinks, fills, portfolios } from "./schema";

export class FillDeletionRepository extends UserScopedRepository {
  constructor(
    db: Database,
    user: ScopedUser,
    private readonly portfolio: PortfolioRef,
  ) {
    super(db, user);
  }

  // Every B3 row the deleted fill stood for stays known, so an import cannot bring the trade
  // back unasked (ADR-0021). The portfolio row lock serialises this with imports.
  async deleteUnassigned(id: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: portfolios.id })
        .from(portfolios)
        .where(and(eq(portfolios.id, this.portfolio.id), eq(portfolios.userId, this.userId)))
        .for("no key update");
      const ownFill = and(
        eq(fills.id, id),
        eq(fills.userId, this.userId),
        eq(fills.portfolioId, this.portfolio.id),
        isNull(fills.operationId),
      );
      const [fill] = await tx
        .select({ importKey: fills.importKey })
        .from(fills)
        .where(ownFill)
        .for("update");
      if (!fill) return false;

      const links = await tx
        .delete(fillImportLinks)
        .where(and(eq(fillImportLinks.fillId, id), eq(fillImportLinks.userId, this.userId)))
        .returning({ importKey: fillImportLinks.importKey });
      await tx.delete(fills).where(ownFill);

      const keys = new Set(links.map((link) => link.importKey));
      if (fill.importKey) keys.add(fill.importKey);
      if (keys.size === 0) return true;
      const stillLinked = await tx
        .select({ importKey: fillImportLinks.importKey })
        .from(fillImportLinks)
        .where(
          and(
            eq(fillImportLinks.userId, this.userId),
            inArray(fillImportLinks.importKey, [...keys]),
          ),
        );
      for (const link of stillLinked) keys.delete(link.importKey);
      if (keys.size > 0) {
        await tx
          .insert(fillImportLinks)
          .values([...keys].map((importKey) => ({ userId: this.userId, importKey, fillId: null })))
          .onConflictDoNothing();
      }
      return true;
    });
  }
}
