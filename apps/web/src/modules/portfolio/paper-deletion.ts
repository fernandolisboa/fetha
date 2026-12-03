import type { Database, Transaction } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";

import { PortfoliosRepository } from "./portfolios-repository";

export type DeletePaperPortfolioResult = { ok: true } | { ok: false; reason: "not_found" };

// Hard delete of one of the user's paper portfolios (docs/adr/0085 "Rename, archive, delete"): its
// fills and operations cascade with it. `discardDependents` runs first, in the same transaction and
// with the portfolio's operations locked, for rows another module keeps about them (journal
// decisions on paper operations, ADR-0022's `no action` reference): `portfolio` cannot import
// `decisions`, which depends on it.
export async function deletePaperPortfolio(
  db: Database,
  user: ScopedUser,
  portfolioId: string,
  discardDependents: (tx: Transaction, operationIds: readonly string[]) => Promise<void>,
): Promise<DeletePaperPortfolioResult> {
  const repository = new PortfoliosRepository(db, user);
  const portfolio = await repository.resolve(portfolioId);
  if (portfolio?.kind !== "paper") {
    return { ok: false, reason: "not_found" };
  }
  return db.transaction(async (tx) => {
    const operationIds = await repository.lockPaperOperationIds(portfolio, tx);
    if (operationIds.length > 0) {
      await discardDependents(tx, operationIds);
    }
    return repository.deletePaper(portfolio, tx);
  });
}
