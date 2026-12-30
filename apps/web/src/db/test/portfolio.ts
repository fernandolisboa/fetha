import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import { ledgerBasis } from "@/modules/portfolio/operation-correction";
import { PortfolioRepository } from "@/modules/portfolio/portfolio-repository";
import { PortfoliosRepository, type PortfolioRef } from "@/modules/portfolio/portfolios-repository";

export function realPortfolio(db: Database, owner: ScopedUser): Promise<PortfolioRef> {
  return new PortfoliosRepository(db, owner).real();
}

export async function paperPortfolio(
  db: Database,
  owner: ScopedUser,
  name = "Simulada",
  startingCashCentavos = 10_000_000,
): Promise<PortfolioRef> {
  const created = await new PortfoliosRepository(db, owner).createPaper({
    name,
    startingCashCentavos,
  });
  if (!created.ok) {
    throw new Error(`test setup: paper portfolio refused (${created.reason})`);
  }
  return created.portfolio;
}

export async function realLedger(db: Database, owner: ScopedUser): Promise<PortfolioRepository> {
  return new PortfolioRepository(db, owner, await realPortfolio(db, owner));
}

// The basis a settlement dialog opened now would send; "unknown" for an operation not this user's.
export async function settlementBasisOf(
  db: Database,
  owner: ScopedUser | null,
  operationId: string,
): Promise<string> {
  if (!owner) return "unknown";
  const portfolio = await new PortfoliosRepository(db, owner).ofOperation(operationId);
  if (!portfolio) return "unknown";
  const ledger = new PortfolioRepository(db, owner, portfolio);
  const operation = (await ledger.listOperations()).find((entry) => entry.id === operationId);
  if (!operation) return "unknown";
  const fills = (await ledger.listFills()).filter((fill) => fill.operationId === operationId);
  return ledgerBasis(operation, fills);
}
