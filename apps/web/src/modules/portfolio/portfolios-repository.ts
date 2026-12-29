import { and, asc, count, eq, isNull, sql } from "drizzle-orm";

import type { Database, Executor, Transaction } from "@/db/client";
import { UserScopedRepository, type ScopedUser } from "@/lib/user-scoped-repository";

import { operations, portfolios, type PortfolioKind } from "./schema";

export const MAX_ACTIVE_PAPER_PORTFOLIOS = 10;

declare const ownedPortfolio: unique symbol;

// A portfolio already resolved through the session user's own `PortfoliosRepository` (docs/adr/
// 0085 "Every derived path takes a resolved portfolio"). The brand keeps a raw id from ever standing in for one: only this file builds it, so
// every ledger read and write downstream (`PortfolioRepository`, `loadPortfolio`, settlement, roll,
// "Executei", "Simular") is handed a portfolio the user was proven to own.
export interface PortfolioRef {
  readonly id: string;
  readonly kind: PortfolioKind;
  readonly name: string;
  readonly startingCashCentavos: number | null;
  readonly createdAt: Date;
  readonly archivedAt: Date | null;
  readonly [ownedPortfolio]: true;
}

export type CreatePaperResult =
  { ok: true; portfolio: PortfolioRef } | { ok: false; reason: "cap_reached" };

export type PaperWriteResult = { ok: true } | { ok: false; reason: "not_found" | "cap_reached" };

const REAL_PORTFOLIO_NAME = "Real";

function toRef(row: typeof portfolios.$inferSelect): PortfolioRef {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    startingCashCentavos: row.startingCashCentavos,
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
  } as PortfolioRef;
}

export class PortfoliosRepository extends UserScopedRepository {
  // The real portfolio, created on first use for a user who has none yet (registration does not
  // know about portfolios). `portfolios_user_id_real_idx` makes a concurrent first use converge
  // on one row instead of two.
  async real(executor: Executor = this.db): Promise<PortfolioRef> {
    await executor
      .insert(portfolios)
      .values({ userId: this.userId, kind: "real", name: REAL_PORTFOLIO_NAME })
      .onConflictDoNothing({
        target: portfolios.userId,
        where: sql`${portfolios.kind} = 'real'`,
      });
    const portfolio = await this.findReal(executor);
    if (!portfolio) {
      throw new Error("real portfolio missing after upsert");
    }
    return portfolio;
  }

  // For a path that must not write: null until something has used the real ledger.
  async findReal(executor: Executor = this.db): Promise<PortfolioRef | null> {
    const [row] = await executor
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.userId, this.userId), eq(portfolios.kind, "real")));
    return row ? toRef(row) : null;
  }

  async hasAnyOperation(): Promise<boolean> {
    const rows = await this.db
      .select({ id: operations.id })
      .from(operations)
      .where(eq(operations.userId, this.userId))
      .limit(1);
    return rows.length > 0;
  }

  async list(): Promise<PortfolioRef[]> {
    await this.real();
    const rows = await this.db
      .select()
      .from(portfolios)
      .where(eq(portfolios.userId, this.userId))
      .orderBy(asc(portfolios.createdAt), asc(portfolios.id));
    const refs = rows.map(toRef);
    return [
      ...refs.filter((ref) => ref.kind === "real"),
      ...refs.filter((ref) => ref.kind === "paper"),
    ];
  }

  async resolve(id: string, executor: Executor = this.db): Promise<PortfolioRef | null> {
    const [row] = await executor
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, id), eq(portfolios.userId, this.userId)));
    return row ? toRef(row) : null;
  }

  // docs/adr/0085 "Rename, archive, delete": an archived paper portfolio is read-only. Every
  // ledger write resolves its portfolio here, so that one rule lives in one place.
  async resolveWritable(id: string, executor: Executor = this.db): Promise<PortfolioRef | null> {
    const portfolio = await this.resolve(id, executor);
    return portfolio && portfolio.archivedAt === null ? portfolio : null;
  }

  async writableOfOperation(operationId: string): Promise<PortfolioRef | null> {
    const portfolio = await this.ofOperation(operationId);
    return portfolio && portfolio.archivedAt === null ? portfolio : null;
  }

  async ofOperation(operationId: string): Promise<PortfolioRef | null> {
    const [row] = await this.db
      .select({ portfolio: portfolios })
      .from(operations)
      .innerJoin(
        portfolios,
        and(eq(portfolios.id, operations.portfolioId), eq(portfolios.userId, this.userId)),
      )
      .where(and(eq(operations.id, operationId), eq(operations.userId, this.userId)));
    return row ? toRef(row.portfolio) : null;
  }

  private async activePaperCount(tx: Transaction): Promise<number> {
    const [row] = await tx
      .select({ value: count() })
      .from(portfolios)
      .where(
        and(
          eq(portfolios.userId, this.userId),
          eq(portfolios.kind, "paper"),
          isNull(portfolios.archivedAt),
        ),
      );
    return row?.value ?? 0;
  }

  // `insertFills`'s own pattern: without a `tx`, opens a fresh transaction; with one, runs inside
  // the caller's ("Simular" into a new portfolio creates it and records its operation together).
  async createPaper(
    input: { name: string; startingCashCentavos: number },
    outerTx?: Transaction,
  ): Promise<CreatePaperResult> {
    const run = async (tx: Transaction): Promise<CreatePaperResult> => {
      await this.lockUserScope(tx, "portfolios");
      if ((await this.activePaperCount(tx)) >= MAX_ACTIVE_PAPER_PORTFOLIOS) {
        return { ok: false, reason: "cap_reached" };
      }
      const [row] = await tx
        .insert(portfolios)
        .values({
          userId: this.userId,
          kind: "paper",
          name: input.name,
          startingCashCentavos: input.startingCashCentavos,
        })
        .returning();
      if (!row) {
        throw new Error("failed to create paper portfolio");
      }
      return { ok: true, portfolio: toRef(row) };
    };
    return outerTx ? run(outerTx) : this.db.transaction(run);
  }

  async rename(portfolio: PortfolioRef, name: string): Promise<PaperWriteResult> {
    const updated = await this.db
      .update(portfolios)
      .set({ name })
      .where(this.ownPaper(portfolio))
      .returning({ id: portfolios.id });
    return updated.length === 1 ? { ok: true } : { ok: false, reason: "not_found" };
  }

  async archive(portfolio: PortfolioRef): Promise<PaperWriteResult> {
    const updated = await this.db
      .update(portfolios)
      .set({ archivedAt: new Date() })
      .where(and(this.ownPaper(portfolio), isNull(portfolios.archivedAt)))
      .returning({ id: portfolios.id });
    return updated.length === 1 ? { ok: true } : { ok: false, reason: "not_found" };
  }

  async restore(portfolio: PortfolioRef): Promise<PaperWriteResult> {
    return this.db.transaction(async (tx) => {
      await this.lockUserScope(tx, "portfolios");
      if ((await this.activePaperCount(tx)) >= MAX_ACTIVE_PAPER_PORTFOLIOS) {
        return { ok: false, reason: "cap_reached" };
      }
      const updated = await tx
        .update(portfolios)
        .set({ archivedAt: null })
        .where(this.ownPaper(portfolio))
        .returning({ id: portfolios.id });
      return updated.length === 1 ? { ok: true } : { ok: false, reason: "not_found" };
    });
  }

  // The ids of a paper portfolio's operations, locked, so a caller deleting the rows that
  // reference them (journal decisions on paper operations) sees every one before the portfolio
  // goes.
  async lockPaperOperationIds(portfolio: PortfolioRef, tx: Transaction): Promise<string[]> {
    const [owned] = await tx
      .select({ id: portfolios.id })
      .from(portfolios)
      .where(this.ownPaper(portfolio))
      .for("update");
    if (!owned) {
      return [];
    }
    const rows = await tx
      .select({ id: operations.id })
      .from(operations)
      .where(and(eq(operations.portfolioId, portfolio.id), eq(operations.userId, this.userId)))
      .for("update");
    return rows.map((row) => row.id);
  }

  // Hard delete (docs/adr/0085 "Rename, archive, delete"): the portfolio's fills and operations
  // cascade with it.
  async deletePaper(
    portfolio: PortfolioRef,
    tx: Transaction,
  ): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
    const deleted = await tx
      .delete(portfolios)
      .where(this.ownPaper(portfolio))
      .returning({ id: portfolios.id });
    return deleted.length === 1 ? { ok: true } : { ok: false, reason: "not_found" };
  }

  private ownPaper(portfolio: PortfolioRef) {
    return and(
      eq(portfolios.id, portfolio.id),
      eq(portfolios.userId, this.userId),
      eq(portfolios.kind, "paper"),
    );
  }
}

// The real portfolio of `user`, for paths that only ever read or write the real ledger (the
// builder's open-operation count, "Executei", plan alerts, the B3 import).
export function realPortfolioFor(
  db: Database,
  user: ScopedUser,
  executor: Executor = db,
): Promise<PortfolioRef> {
  return new PortfoliosRepository(db, user).real(executor);
}

export function findRealPortfolioFor(db: Database, user: ScopedUser): Promise<PortfolioRef | null> {
  return new PortfoliosRepository(db, user).findReal();
}
