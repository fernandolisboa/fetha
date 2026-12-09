import { and, desc, eq, lt } from "drizzle-orm";
import {
  sessionDateSchema,
  storedRebalanceProposalSchema,
  type SessionDate,
  type StoredRebalanceProposal,
} from "@fetha/contracts";
import type { RebalanceProposal } from "@fetha/engine";

import type { Executor, Transaction } from "@/db/client";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import type { PortfolioRef } from "../portfolios-repository";
import {
  portfolios,
  rebalanceProposals,
  type PortfolioKind,
  type RebalanceProposalStatus,
  type RebalanceTrigger,
} from "../schema";

export interface RebalanceProposalRecord {
  id: string;
  portfolioId: string;
  portfolioName: string;
  portfolioKind: PortfolioKind;
  portfolioArchived: boolean;
  session: SessionDate;
  trigger: RebalanceTrigger;
  status: RebalanceProposalStatus;
  proposal: StoredRebalanceProposal;
  engineVersion: string;
  createdAt: Date;
  resolvedAt: Date | null;
}

export type ResolvedStatus = Exclude<RebalanceProposalStatus, "open" | "superseded">;

const HISTORY_LIMIT = 50;

interface JoinedRow {
  proposal: typeof rebalanceProposals.$inferSelect;
  portfolio: typeof portfolios.$inferSelect;
}

function toRecord({ proposal, portfolio }: JoinedRow): RebalanceProposalRecord | null {
  const parsed = storedRebalanceProposalSchema.safeParse(proposal.proposal);
  if (!parsed.success) {
    console.error("rebalance proposal: a stored proposal could not be read");
    return null;
  }
  return {
    id: proposal.id,
    portfolioId: portfolio.id,
    portfolioName: portfolio.name,
    portfolioKind: portfolio.kind,
    portfolioArchived: portfolio.archivedAt !== null,
    session: sessionDateSchema.parse(proposal.session),
    trigger: proposal.trigger,
    status: proposal.status,
    proposal: parsed.data,
    engineVersion: proposal.engineVersion,
    createdAt: proposal.createdAt,
    resolvedAt: proposal.resolvedAt,
  };
}

// docs/adr/0093 "Storage" and "/sinais and the actions". Every read joins the portfolio through
// this user's own id, so a foreign proposal or portfolio id reads nothing.
export class RebalanceProposalsRepository extends UserScopedRepository {
  // One per portfolio per session: a re-run inserts nothing. A stored proposal supersedes the
  // portfolio's older open ones, so only the newest is actionable.
  async record(
    portfolio: PortfolioRef,
    input: {
      session: SessionDate;
      trigger: RebalanceTrigger;
      proposal: RebalanceProposal;
    },
  ): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(rebalanceProposals)
        .values({
          userId: this.userId,
          portfolioId: portfolio.id,
          session: input.session,
          trigger: input.trigger,
          proposal: input.proposal,
          engineVersion: input.proposal.provenance.engineVersion,
        })
        .onConflictDoNothing({
          target: [rebalanceProposals.portfolioId, rebalanceProposals.session],
        })
        .returning({ id: rebalanceProposals.id });
      if (inserted.length === 0) return false;
      await tx
        .update(rebalanceProposals)
        .set({ status: "superseded", resolvedAt: new Date() })
        .where(
          and(
            eq(rebalanceProposals.userId, this.userId),
            eq(rebalanceProposals.portfolioId, portfolio.id),
            eq(rebalanceProposals.status, "open"),
            lt(rebalanceProposals.session, input.session),
          ),
        );
      return true;
    });
  }

  private joined(executor: Executor = this.db) {
    return executor
      .select({ proposal: rebalanceProposals, portfolio: portfolios })
      .from(rebalanceProposals)
      .innerJoin(
        portfolios,
        and(eq(portfolios.id, rebalanceProposals.portfolioId), eq(portfolios.userId, this.userId)),
      );
  }

  async listOpen(): Promise<RebalanceProposalRecord[]> {
    const rows = await this.joined()
      .where(and(eq(rebalanceProposals.userId, this.userId), eq(rebalanceProposals.status, "open")))
      .orderBy(desc(rebalanceProposals.session), desc(rebalanceProposals.createdAt));
    return rows.flatMap((row) => toRecord(row) ?? []);
  }

  async history(portfolio: PortfolioRef): Promise<RebalanceProposalRecord[]> {
    const rows = await this.joined()
      .where(
        and(
          eq(rebalanceProposals.userId, this.userId),
          eq(rebalanceProposals.portfolioId, portfolio.id),
        ),
      )
      .orderBy(desc(rebalanceProposals.session), desc(rebalanceProposals.createdAt))
      .limit(HISTORY_LIMIT);
    return rows.flatMap((row) => toRecord(row) ?? []);
  }

  async findOpen(
    id: string,
    executor: Executor = this.db,
  ): Promise<RebalanceProposalRecord | null> {
    const [row] = await this.joined(executor).where(
      and(
        eq(rebalanceProposals.id, id),
        eq(rebalanceProposals.userId, this.userId),
        eq(rebalanceProposals.status, "open"),
      ),
    );
    return row ? toRecord(row) : null;
  }

  // Conditional on `open`: of two concurrent resolutions, exactly one updates the row.
  async resolve(id: string, status: ResolvedStatus, tx?: Transaction): Promise<boolean> {
    const updated = await (tx ?? this.db)
      .update(rebalanceProposals)
      .set({ status, resolvedAt: new Date() })
      .where(
        and(
          eq(rebalanceProposals.id, id),
          eq(rebalanceProposals.userId, this.userId),
          eq(rebalanceProposals.status, "open"),
        ),
      )
      .returning({ id: rebalanceProposals.id });
    return updated.length === 1;
  }
}
