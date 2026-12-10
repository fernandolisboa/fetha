import { and, eq, isNull, sql } from "drizzle-orm";
import {
  rebalanceTargetSchema,
  sessionDateSchema,
  type RebalanceTarget,
  type SessionDate,
} from "@fetha/contracts";

import type { Database, Executor } from "@/db/client";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import type { PortfolioRef } from "../portfolios-repository";
import { portfolios, rebalanceTargets } from "../schema";

function toTarget(row: typeof rebalanceTargets.$inferSelect): RebalanceTarget | null {
  const parsed = rebalanceTargetSchema.safeParse({
    assets: row.assets,
    cashWeight: row.cashWeight,
    policy: {
      calendar: row.calendar,
      band: row.band,
      minimumTrade: row.minimumTradeCentavos,
      mode: row.mode,
      lots: row.lots,
    },
  });
  return parsed.success ? parsed.data : null;
}

// docs/adr/0093 "Storage": at most one target per portfolio, always through a `PortfolioRef` the
// session user's own `PortfoliosRepository` resolved.
export class RebalanceTargetsRepository extends UserScopedRepository {
  async forPortfolio(
    portfolio: PortfolioRef,
    executor: Executor = this.db,
  ): Promise<RebalanceTarget | null> {
    const [row] = await executor
      .select()
      .from(rebalanceTargets)
      .where(
        and(
          eq(rebalanceTargets.portfolioId, portfolio.id),
          eq(rebalanceTargets.userId, this.userId),
        ),
      );
    return row ? toTarget(row) : null;
  }

  async lastCalendarCheck(portfolio: PortfolioRef): Promise<SessionDate | null> {
    const [row] = await this.db
      .select({ session: rebalanceTargets.lastCalendarCheckSession })
      .from(rebalanceTargets)
      .where(
        and(
          eq(rebalanceTargets.portfolioId, portfolio.id),
          eq(rebalanceTargets.userId, this.userId),
        ),
      );
    return row?.session ? sessionDateSchema.parse(row.session) : null;
  }

  // Never moves back: re-running an older session leaves a newer check in place.
  async markCalendarChecked(
    portfolio: PortfolioRef,
    session: SessionDate,
    executor: Executor = this.db,
  ): Promise<void> {
    await executor
      .update(rebalanceTargets)
      .set({
        lastCalendarCheckSession: sql`greatest(${rebalanceTargets.lastCalendarCheckSession}, ${session}::date)`,
      })
      .where(
        and(
          eq(rebalanceTargets.portfolioId, portfolio.id),
          eq(rebalanceTargets.userId, this.userId),
        ),
      );
  }

  async resetCalendarCheck(portfolio: PortfolioRef, executor: Executor = this.db): Promise<void> {
    await executor
      .update(rebalanceTargets)
      .set({ lastCalendarCheckSession: null })
      .where(
        and(
          eq(rebalanceTargets.portfolioId, portfolio.id),
          eq(rebalanceTargets.userId, this.userId),
        ),
      );
  }

  // docs/adr/0093 "When a proposal is due": a changed calendar starts unchecked, so the new
  // calendar's first proposal comes on the next evaluation; any other edit keeps the period's check
  // (the caller resets it when the edit superseded the period's calendar proposal).
  async save(
    portfolio: PortfolioRef,
    target: RebalanceTarget,
    executor: Executor = this.db,
  ): Promise<void> {
    const values = {
      assets: target.assets,
      cashWeight: target.cashWeight,
      calendar: target.policy.calendar,
      band: target.policy.band,
      minimumTradeCentavos: target.policy.minimumTrade,
      mode: target.policy.mode,
      lots: target.policy.lots,
    };
    await executor
      .insert(rebalanceTargets)
      .values({ ...values, userId: this.userId, portfolioId: portfolio.id })
      .onConflictDoUpdate({
        target: rebalanceTargets.portfolioId,
        set: {
          ...values,
          lastCalendarCheckSession: sql`case when ${rebalanceTargets.calendar} is distinct from excluded.calendar then null else ${rebalanceTargets.lastCalendarCheckSession} end`,
          updatedAt: new Date(),
        },
        setWhere: eq(rebalanceTargets.userId, this.userId),
      });
  }

  async remove(portfolio: PortfolioRef, executor: Executor = this.db): Promise<boolean> {
    const deleted = await executor
      .delete(rebalanceTargets)
      .where(
        and(
          eq(rebalanceTargets.portfolioId, portfolio.id),
          eq(rebalanceTargets.userId, this.userId),
        ),
      )
      .returning({ id: rebalanceTargets.id });
    return deleted.length === 1;
  }
}

export interface TargetOwner {
  userId: string;
  portfolioId: string;
}

// The nightly step's own system read (docs/adr/0093 "When a proposal is due"), like
// `executedPlanUserIds`: which portfolios, of which users, have a target and are not archived.
// Each one is then resolved again through that user's own `PortfoliosRepository`.
export async function portfoliosWithTargets(db: Database): Promise<TargetOwner[]> {
  return db
    .select({ userId: rebalanceTargets.userId, portfolioId: rebalanceTargets.portfolioId })
    .from(rebalanceTargets)
    .innerJoin(
      portfolios,
      and(
        eq(portfolios.id, rebalanceTargets.portfolioId),
        eq(portfolios.userId, rebalanceTargets.userId),
      ),
    )
    .where(isNull(portfolios.archivedAt))
    .orderBy(rebalanceTargets.userId, rebalanceTargets.portfolioId);
}
