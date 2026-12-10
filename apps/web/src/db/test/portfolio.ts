import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";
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
