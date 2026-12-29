import { cache } from "react";
import type { SessionDate, Ticker } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { recordAccess } from "@/modules/audit";
import { forCurrentUser, requireUser } from "@/modules/auth";

import { PortfolioRepository } from "./portfolio-repository";
import { loadPortfolio, type PortfolioReadModel } from "./portfolio-service";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";
import type { OperationStatus } from "./schema";

// One portfolio of the signed-in user, valued now: the real one by default, or the one
// `portfolioId` names when this user owns it. A paper portfolio's read is logged exactly like the
// real one's (docs/adr/0085, ADR-0027). Null when the id is not one of this user's portfolios.
export const getMyPortfolio = cache(
  async (portfolioId?: string | null): Promise<PortfolioReadModel | null> => {
    const user = await requireUser();
    const portfolios = new PortfoliosRepository(getDb(), user);
    const portfolio = portfolioId ? await portfolios.resolve(portfolioId) : await portfolios.real();
    if (!portfolio) return null;
    await recordAccess("portfolio_read");
    return loadPortfolio(getDb(), user, portfolio, nowInstant());
  },
);

export const getMyPortfolios = cache(async (): Promise<PortfolioRef[]> => {
  const repository = await forCurrentUser(getDb(), PortfoliosRepository);
  await recordAccess("portfolio_read");
  return repository.list();
});

export interface OperationSummary {
  id: string;
  underlying: Ticker;
  status: OperationStatus;
  openedAt: SessionDate;
  closedAt: SessionDate | null;
  portfolio: PortfolioRef;
  // docs/adr/0092: a backdated study, shown as retroactive.
  backdated: boolean;
}

// An operation's own row, with none of `getMyPortfolio`'s engine valuation (#382 review
// advisory): the operation page header only ever needs the underlying and status it was recorded
// with, and which portfolio it sits in.
export const getMyOperationSummary = cache(
  async (operationId: string): Promise<OperationSummary | null> => {
    const user = await requireUser();
    const portfolio = await new PortfoliosRepository(getDb(), user).ofOperation(operationId);
    if (!portfolio) return null;
    await recordAccess("portfolio_read");
    const repository = new PortfolioRepository(getDb(), user, portfolio);
    const [operations, fills] = await Promise.all([
      repository.listOperations(),
      portfolio.kind === "paper" ? repository.listFills() : [],
    ]);
    const operation = operations.find((candidate) => candidate.id === operationId);
    if (!operation) return null;
    return {
      id: operation.id,
      underlying: operation.underlying,
      status: operation.status,
      openedAt: operation.openedAt,
      closedAt: operation.closedAt,
      portfolio,
      backdated: fills.some(
        (fill) => fill.operationId === operationId && fill.source === "paper_backdated",
      ),
    };
  },
);

export const hasMyAnyOperation = cache(async (): Promise<boolean> => {
  const repository = await forCurrentUser(getDb(), PortfoliosRepository);
  await recordAccess("portfolio_read");
  return repository.hasAnyOperation();
});
