import { cache } from "react";
import type { RebalanceTarget } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { recordAccess } from "@/modules/audit";
import { requireUser } from "@/modules/auth";
import { listedShareTickersAmong } from "@/modules/market-data";

import { PortfolioRepository } from "../portfolio-repository";
import { PortfoliosRepository } from "../portfolios-repository";
import { RebalanceProposalsRepository, type RebalanceProposalRecord } from "./proposals-repository";
import { RebalanceTargetsRepository } from "./targets-repository";
import { shareSalesWarning, type ShareSalesWarning } from "./tax-warning";

export interface RebalanceInboxEntry {
  record: RebalanceProposalRecord;
  // Real portfolio only (docs/adr/0093 "Tax warning"): a paper portfolio pays no tax.
  taxWarning: ShareSalesWarning | null;
}

// Open proposals for /sinais. They read holdings, so the read is logged like the Carteira's
// (docs/adr/0093 "LGPD").
export const getMyRebalanceInbox = cache(async (): Promise<RebalanceInboxEntry[]> => {
  const user = await requireUser();
  const db = getDb();
  const open = await new RebalanceProposalsRepository(db, user).listOpen();
  if (open.length === 0) return [];
  await recordAccess("portfolio_read");
  const real = open.some((entry) => entry.portfolioKind === "real")
    ? await new PortfoliosRepository(db, user).real()
    : null;
  const realFills = real ? await new PortfolioRepository(db, user, real).listFills() : [];
  const tickers = [
    ...open.flatMap((entry) => entry.proposal.trades.map((trade) => trade.ticker)),
    ...realFills.map((fill) => fill.ticker),
  ];
  const shares = await listedShareTickersAmong(db, tickers);
  // docs/adr/0093 "Tax warning": the current São Paulo month, since the session the user will
  // execute in is not known yet; the detail says so.
  const month = todaySaoPauloDate().slice(0, 7);
  return open.map((record) => ({
    record,
    taxWarning:
      record.portfolioKind === "real"
        ? shareSalesWarning({
            month,
            fills: realFills.filter((fill) => fill.assetClass === "stock"),
            trades: record.proposal.trades,
            isShare: (ticker) => shares.has(ticker),
          })
        : null,
  }));
});

export interface RebalanceTargetView {
  target: RebalanceTarget | null;
  history: RebalanceProposalRecord[];
}

// The Carteira's "Carteira-alvo" panel for one of this user's portfolios; null for an id that is
// not theirs.
export const getMyRebalanceTarget = cache(
  async (portfolioId: string): Promise<RebalanceTargetView | null> => {
    const user = await requireUser();
    const db = getDb();
    const portfolio = await new PortfoliosRepository(db, user).resolve(portfolioId);
    if (!portfolio) return null;
    await recordAccess("portfolio_read");
    const [target, history] = await Promise.all([
      new RebalanceTargetsRepository(db, user).forPortfolio(portfolio),
      new RebalanceProposalsRepository(db, user).history(portfolio),
    ]);
    return { target, history };
  },
);
