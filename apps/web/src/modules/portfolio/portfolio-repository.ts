import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  decimalStringSchema,
  sessionDateSchema,
  tickerSchema,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";

import type { Database, Transaction } from "@/db/client";
import { postgresErrorOf } from "@/db/pg-error";
import { UserScopedRepository, type ScopedUser } from "@/lib/user-scoped-repository";

import type { LedgerFill } from "./bookkeeping";
import { ledgerBasis, type Correction, type CorrectionRefusal } from "./operation-correction";
import type { GroupRefusal } from "./operation-plan";
import { lockPortfolio } from "./portfolio-lock";
import type { PortfolioRef } from "./portfolios-repository";
import { RecordedRepeats, type RepeatRefusal } from "./recorded-repeats";
import { NO_ANSWERS, type RepeatAnswers } from "./repeat-answers";
import {
  fills,
  operations,
  type AssetClass,
  type FillSide,
  type FillSource,
  type OperationStatus,
} from "./schema";

const INSERT_CHUNK = 1000;

export interface FillRecord extends LedgerFill {
  id: string;
  source: FillSource;
  operationId: string | null;
}

export interface OperationRecord {
  id: string;
  underlying: Ticker;
  status: OperationStatus;
  expiry: SessionDate | null;
  openedAt: SessionDate;
  closedAt: SessionDate | null;
  rolledFromOperationId: string | null;
}

export interface NewFill {
  id?: string;
  ticker: Ticker;
  assetClass: AssetClass;
  side: FillSide;
  quantity: number;
  price: DecimalString;
  session: SessionDate;
  costsCentavos: number;
  expiry: SessionDate | null;
  source: FillSource;
  importKey: string | null;
}

export interface OperationWrite {
  underlying: Ticker;
  expiry: SessionDate | null;
  openedAt: SessionDate;
  status: Exclude<OperationStatus, "expired">;
  closedAt: SessionDate | null;
}

// Decides the operation's state from its complete fill set, inside the
// transaction that locks those fills (operation-plan.ts's `planOperation`).
export type PlanFromFills = (
  fills: FillRecord[],
) => { ok: true; state: OperationWrite } | { ok: false; reason: GroupRefusal };

export type GroupResult =
  | { ok: true; operationId: string }
  | {
      ok: false;
      reason: "fills_unavailable" | "operation_unavailable" | "mixed_backdated" | GroupRefusal;
    };

// docs/adr/0092 "Backdated studies stay studies": backdated fills join only an operation that is
// already a study. A forward operation may carry decisions, which a study never can; a forward
// fill joining a study leaves it a study, so an open study can still be closed going forward.
function addsBackdatedToForward(
  current: readonly { source: FillSource }[],
  selected: readonly { source: FillSource }[],
): boolean {
  const isBackdated = (row: { source: FillSource }) => row.source === "paper_backdated";
  return current.length > 0 && selected.some(isBackdated) && !current.some(isBackdated);
}

export type WriteResult = { ok: true } | { ok: false; reason: "not_found" | "conflict" };

// A roll (#382) replaces one open operation with another: the closing fills settle every leg of
// the source operation to zero, and the opening fills form a brand new operation that carries
// `rolledFromOperationId` back to the source. `not_flat`: the closing fills do not prove the
// source operation is zeroed.
export type RollResult =
  | { ok: true; newOperationId: string }
  | { ok: false; reason: "not_found" | "conflict" | "not_flat" | GroupRefusal }
  | RepeatRefusal;

// A journal decision references the operation (ADR-0022 item 2): the
// database refuses the delete, so the append-only journal never points at an
// operation that no longer exists.
export type UngroupResult = WriteResult | { ok: false; reason: "has_decisions" };

const DECISION_OPERATION_FK = "decisions_operation_id_user_id_operations_id_user_id_fk";

function isReferencedByDecision(error: unknown): boolean {
  const candidate = postgresErrorOf(error);
  return candidate?.code === "23503" && candidate.constraint === DECISION_OPERATION_FK;
}

// Explicit rather than `.returning()`: a bare `.returning()` on `fills`
// cannot read back `seq`, an identity column drizzle marks as not-null only
// on select.
const FILL_COLUMNS = {
  id: fills.id,
  seq: fills.seq,
  ticker: fills.ticker,
  assetClass: fills.assetClass,
  side: fills.side,
  quantity: fills.quantity,
  price: fills.price,
  session: fills.session,
  costsCentavos: fills.costsCentavos,
  source: fills.source,
  expiry: fills.expiry,
  operationId: fills.operationId,
};

type FillRow = {
  [K in keyof typeof FILL_COLUMNS]: (typeof FILL_COLUMNS)[K]["_"]["data"] | null;
};

function toFillRecord(row: FillRow): FillRecord {
  return {
    id: row.id as string,
    seq: row.seq as number,
    ticker: tickerSchema.parse(row.ticker),
    assetClass: row.assetClass as AssetClass,
    side: row.side as FillSide,
    quantity: row.quantity as number,
    price: decimalStringSchema.parse(row.price),
    session: sessionDateSchema.parse(row.session),
    costsCentavos: row.costsCentavos as number,
    source: row.source as FillSource,
    expiry: row.expiry ? sessionDateSchema.parse(row.expiry) : null,
    operationId: row.operationId,
  };
}

function toOperationRecord(row: typeof operations.$inferSelect): OperationRecord {
  return {
    id: row.id,
    underlying: tickerSchema.parse(row.underlying),
    status: row.status,
    expiry: row.expiry,
    openedAt: row.openedAt,
    closedAt: row.closedAt,
    rolledFromOperationId: row.rolledFromOperationId,
  };
}

export type CorrectionResult =
  { ok: true } | { ok: false; reason: "not_found" | "conflict" | CorrectionRefusal };

export interface CorrectionLedger {
  operation: OperationRecord;
  fills: FillRecord[];
  isRollSource: boolean;
}

// Thrown inside `roll`'s transaction on every post-write refusal, so Postgres rolls every write
// of that attempt back instead of committing a half-executed roll (#382):
// returning `{ ok: false }` from a Drizzle transaction callback still commits whatever the
// callback already wrote.
class RollRefusal extends Error {
  constructor(public readonly refusal: Exclude<RollResult, { ok: true }>) {
    super(`roll refused: ${refusal.reason}`);
  }
}

// One portfolio's ledger (docs/adr/0085): every read and write is scoped by the session user and
// by a portfolio that user's own `PortfoliosRepository` resolved, never a raw id.
export class PortfolioRepository extends UserScopedRepository {
  constructor(
    db: Database,
    user: ScopedUser,
    private readonly portfolio: PortfolioRef,
  ) {
    super(db, user);
  }

  private get portfolioId(): string {
    return this.portfolio.id;
  }

  async listFills(): Promise<FillRecord[]> {
    const rows = await this.db
      .select(FILL_COLUMNS)
      .from(fills)
      .where(and(eq(fills.userId, this.userId), eq(fills.portfolioId, this.portfolioId)))
      .orderBy(asc(fills.session), asc(fills.seq));
    return rows.map(toFillRecord);
  }

  async listTakenOutFillIds(): Promise<Set<string>> {
    const rows = await this.db
      .select({ id: fills.id })
      .from(fills)
      .where(
        and(
          eq(fills.userId, this.userId),
          eq(fills.portfolioId, this.portfolioId),
          isNotNull(fills.takenOutAt),
        ),
      );
    return new Set(rows.map((row) => row.id));
  }

  async listOperations(): Promise<OperationRecord[]> {
    const rows = await this.db
      .select()
      .from(operations)
      .where(and(eq(operations.userId, this.userId), eq(operations.portfolioId, this.portfolioId)))
      .orderBy(asc(operations.openedAt), asc(operations.createdAt));
    return rows.map(toOperationRecord);
  }

  // Idempotent for import-keyed fills (ADR-0021 item 7): a key this user
  // already has is skipped, never duplicated or overwritten. Without a
  // `tx`, this chunked insert opens and commits its own transaction; a
  // caller already inside its own `db.transaction`
  // (`recordFillsAsOperation`, which inserts fills, groups them and lets
  // its own caller link a plan, all in one transaction) passes that `tx`
  // instead, so this runs inside it rather than opening a nested one — a
  // statically typed `Transaction` parameter, not a runtime
  // `Database | Transaction` union, so no cast is ever needed to tell the
  // two apart (#381).
  async insertFills(
    newFills: readonly NewFill[],
    tx?: Transaction,
  ): Promise<{ inserted: number; ids: string[] }> {
    if (newFills.length === 0) {
      return { inserted: 0, ids: [] };
    }
    // Postgres caps one statement at 65,535 bind parameters (~13 per fill).
    const insertChunks = async (
      executor: Transaction | Database,
    ): Promise<{ inserted: number; ids: string[] }> => {
      const ids: string[] = [];
      for (let start = 0; start < newFills.length; start += INSERT_CHUNK) {
        const rows = await executor
          .insert(fills)
          .values(
            newFills
              .slice(start, start + INSERT_CHUNK)
              .map((fill) => ({ ...fill, userId: this.userId, portfolioId: this.portfolioId })),
          )
          .onConflictDoNothing({
            target: [fills.userId, fills.importKey],
            where: sql`${fills.importKey} is not null`,
          })
          .returning({ id: fills.id });
        ids.push(...rows.map((row) => row.id));
      }
      return { inserted: ids.length, ids };
    };
    if (tx) {
      return insertChunks(tx);
    }
    return this.db.transaction(insertChunks);
  }

  // An option fill imported before its series reached the reference data is
  // stored without an expiry; a later import fills it in once it resolves.
  async resolveExpiries(resolved: readonly { id: string; expiry: SessionDate }[]): Promise<void> {
    for (const { id, expiry } of resolved) {
      await this.db
        .update(fills)
        .set({ expiry })
        .where(
          and(
            eq(fills.id, id),
            eq(fills.userId, this.userId),
            eq(fills.portfolioId, this.portfolioId),
            isNull(fills.expiry),
          ),
        );
    }
  }

  // Assigns unassigned fills to a new operation (operationId null) or to an
  // open one, re-planning the operation from its whole fill set under row
  // locks so a concurrent grouping cannot take the same fill twice.
  // `insertFills`'s own pattern: without a `tx`, opens a fresh
  // transaction; with one, runs inside a caller's own.
  async group(
    operationId: string | null,
    fillIds: readonly string[],
    plan: PlanFromFills,
    outerTx?: Transaction,
  ): Promise<GroupResult> {
    const ids = [...new Set(fillIds)];
    if (ids.length === 0) {
      return { ok: false, reason: "fills_unavailable" };
    }
    const run = async (tx: Transaction): Promise<GroupResult> => {
      if (operationId) {
        const [existing] = await tx
          .select({ id: operations.id })
          .from(operations)
          .where(
            and(
              eq(operations.id, operationId),
              eq(operations.userId, this.userId),
              eq(operations.portfolioId, this.portfolioId),
              eq(operations.status, "open"),
            ),
          )
          .for("update");
        if (!existing) {
          return { ok: false, reason: "operation_unavailable" };
        }
      }
      const selected = await tx
        .select(FILL_COLUMNS)
        .from(fills)
        .where(
          and(
            inArray(fills.id, ids),
            eq(fills.userId, this.userId),
            eq(fills.portfolioId, this.portfolioId),
            isNull(fills.operationId),
          ),
        )
        .for("update");
      if (selected.length !== ids.length) {
        return { ok: false, reason: "fills_unavailable" };
      }
      const current = operationId
        ? await tx
            .select(FILL_COLUMNS)
            .from(fills)
            .where(
              and(
                eq(fills.operationId, operationId),
                eq(fills.userId, this.userId),
                eq(fills.portfolioId, this.portfolioId),
              ),
            )
            .for("update")
        : [];

      if (addsBackdatedToForward(current, selected)) {
        return { ok: false, reason: "mixed_backdated" };
      }
      const planned = plan([...current, ...selected].map(toFillRecord));
      if (!planned.ok) {
        return { ok: false, reason: planned.reason };
      }

      let targetId = operationId;
      if (targetId) {
        await tx
          .update(operations)
          .set(planned.state)
          .where(
            and(
              eq(operations.id, targetId),
              eq(operations.userId, this.userId),
              eq(operations.portfolioId, this.portfolioId),
            ),
          );
      } else {
        const [created] = await tx
          .insert(operations)
          .values({ ...planned.state, userId: this.userId, portfolioId: this.portfolioId })
          .returning({ id: operations.id });
        targetId = created?.id ?? null;
      }
      if (!targetId) {
        throw new Error("failed to create operation");
      }
      await tx
        .update(fills)
        .set({ operationId: targetId })
        .where(
          and(
            inArray(fills.id, ids),
            eq(fills.userId, this.userId),
            eq(fills.portfolioId, this.portfolioId),
          ),
        );
      if (operationId) {
        await this.markFillsRevised(tx, operationId, "if_revised");
      }
      return { ok: true, operationId: targetId };
    };
    if (outerTx) {
      return run(outerTx);
    }
    return this.db.transaction(run);
  }

  async ungroup(operationId: string): Promise<UngroupResult> {
    try {
      return await this.ungroupInTransaction(operationId);
    } catch (error) {
      if (isReferencedByDecision(error)) {
        return { ok: false, reason: "has_decisions" };
      }
      throw error;
    }
  }

  private async ungroupInTransaction(operationId: string): Promise<WriteResult> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: operations.id })
        .from(operations)
        .where(
          and(
            eq(operations.id, operationId),
            eq(operations.userId, this.userId),
            eq(operations.portfolioId, this.portfolioId),
            eq(operations.status, "open"),
          ),
        )
        .for("update");
      if (!existing) {
        return { ok: false, reason: "not_found" };
      }
      await tx
        .update(fills)
        .set({ operationId: null })
        .where(
          and(
            eq(fills.operationId, operationId),
            eq(fills.userId, this.userId),
            eq(fills.portfolioId, this.portfolioId),
          ),
        );
      await tx
        .delete(operations)
        .where(
          and(
            eq(operations.id, operationId),
            eq(operations.userId, this.userId),
            eq(operations.portfolioId, this.portfolioId),
          ),
        );
      return { ok: true };
    });
  }

  // Confirms a settlement (ADR-0021 item 6). `basis` is the ledger
  // the proposal was computed from: if the operation changed since, the
  // write is refused rather than settling legs the user never saw.
  async settle(
    operationId: string,
    basis: string,
    settlementFills: readonly Omit<NewFill, "source" | "importKey">[],
    closedAt: SessionDate,
  ): Promise<WriteResult> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ status: operations.status, closedAt: operations.closedAt })
        .from(operations)
        .where(
          and(
            eq(operations.id, operationId),
            eq(operations.userId, this.userId),
            eq(operations.portfolioId, this.portfolioId),
            eq(operations.status, "open"),
          ),
        )
        .for("update");
      if (!existing) {
        return { ok: false, reason: "not_found" };
      }
      const current = await tx
        .select(FILL_COLUMNS)
        .from(fills)
        .where(
          and(
            eq(fills.operationId, operationId),
            eq(fills.userId, this.userId),
            eq(fills.portfolioId, this.portfolioId),
          ),
        )
        .for("update");
      if (ledgerBasis(existing, current.map(toFillRecord)) !== basis) {
        return { ok: false, reason: "conflict" };
      }
      if (settlementFills.length > 0) {
        await tx.insert(fills).values(
          settlementFills.map((fill) => ({
            ...fill,
            userId: this.userId,
            portfolioId: this.portfolioId,
            operationId,
            source: "settlement" as const,
            importKey: null,
          })),
        );
      }
      await tx
        .update(operations)
        .set({ status: "expired", closedAt })
        .where(
          and(
            eq(operations.id, operationId),
            eq(operations.userId, this.userId),
            eq(operations.portfolioId, this.portfolioId),
          ),
        );
      await this.markFillsRevised(tx, operationId, "if_revised");
      return { ok: true };
    });
  }

  // Corrects an operation's fills in one transaction (ADR-0021 "correcting a closed
  // operation"): the settlement is undone, the edits applied and the operation planned again,
  // under row locks and only if nothing changed since the preview `basis` was taken from.
  async correct(
    operationId: string,
    basis: string,
    plan: (ledger: CorrectionLedger) => Correction,
  ): Promise<CorrectionResult> {
    const ofOperation = and(
      eq(operations.id, operationId),
      eq(operations.userId, this.userId),
      eq(operations.portfolioId, this.portfolioId),
    );
    const ofItsFills = and(
      eq(fills.operationId, operationId),
      eq(fills.userId, this.userId),
      eq(fills.portfolioId, this.portfolioId),
    );
    return this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(operations).where(ofOperation).for("update");
      if (!row) {
        return { ok: false, reason: "not_found" };
      }
      const operation = toOperationRecord(row);
      const current = (
        await tx
          .select(FILL_COLUMNS)
          .from(fills)
          .where(ofItsFills)
          .orderBy(asc(fills.session), asc(fills.seq))
          .for("update")
      ).map(toFillRecord);
      if (ledgerBasis(operation, current) !== basis) {
        return { ok: false, reason: "conflict" };
      }
      const rolledTo = await tx
        .select({ id: operations.id })
        .from(operations)
        .where(
          and(
            eq(operations.rolledFromOperationId, operationId),
            eq(operations.userId, this.userId),
            eq(operations.portfolioId, this.portfolioId),
          ),
        );
      const planned = plan({ operation, fills: current, isRollSource: rolledTo.length > 0 });
      if (!planned.ok) {
        return planned;
      }

      if (planned.undoneIds.length > 0) {
        await tx.delete(fills).where(and(ofItsFills, inArray(fills.id, planned.undoneIds)));
      }
      for (const { id, price, quantity, costsCentavos } of planned.edited) {
        await tx
          .update(fills)
          .set({ price, quantity, costsCentavos })
          .where(and(ofItsFills, eq(fills.id, id)));
      }
      if (planned.removedIds.length > 0) {
        await tx
          .update(fills)
          .set({ operationId: null, takenOutAt: sql`clock_timestamp()` })
          .where(and(ofItsFills, inArray(fills.id, planned.removedIds)));
      }
      const { underlying, expiry, openedAt, status, closedAt } = planned.state;
      await tx
        .update(operations)
        .set({ underlying, expiry, openedAt, status, closedAt })
        .where(ofOperation);
      await this.markFillsRevised(tx, operationId, "always");
      return { ok: true };
    });
  }

  // A roll moves a covered call's stock fills to the later operation, so a decision on an
  // earlier one reads them there: the mark goes up the whole `rolledFrom` chain. It is the
  // database's clock, read after each operation's own row lock, the same clock a score is stamped by.
  private async markFillsRevised(
    tx: Transaction,
    operationId: string,
    when: "always" | "if_revised",
  ): Promise<void> {
    let id: string | null = operationId;
    let mustAlreadyBeRevised = when === "if_revised";
    while (id) {
      const own = and(
        eq(operations.id, id),
        eq(operations.userId, this.userId),
        eq(operations.portfolioId, this.portfolioId),
      );
      const [row]: { rolledFrom: string | null; revisedAt: Date | null }[] = await tx
        .select({
          rolledFrom: operations.rolledFromOperationId,
          revisedAt: operations.fillsRevisedAt,
        })
        .from(operations)
        .where(own)
        .for("update");
      if (!row || (mustAlreadyBeRevised && !row.revisedAt)) return;
      await tx
        .update(operations)
        .set({ fillsRevisedAt: sql`clock_timestamp()` })
        .where(own);
      id = row.rolledFrom;
      mustAlreadyBeRevised = false;
    }
  }

  // Records a roll (#382): closes the source operation with `closingFills`, then groups
  // `openingFills` into a brand new operation that points back at it. `expectedFillIds` guards
  // the same way `settle`'s does, against the source operation having changed since the
  // proposal was priced. A covered call's stock leg is never closed: its fills carry forward,
  // `operationId` reassigned to the new operation, so the cost basis is kept (ADR-0080).
  async roll(
    operationId: string,
    expectedFillIds: readonly string[],
    closingFills: readonly NewFill[],
    openingFills: readonly NewFill[],
    rolledAt: SessionDate,
    plan: PlanFromFills,
    answers: RepeatAnswers = NO_ANSWERS,
  ): Promise<RollResult> {
    if (openingFills.length === 0) {
      return { ok: false, reason: "empty" };
    }
    try {
      const newOperationId = await this.db.transaction(async (tx) => {
        if (this.portfolio.kind === "real") {
          await lockPortfolio(tx, this.userId, this.portfolioId);
        }
        const [existing] = await tx
          .select({ id: operations.id })
          .from(operations)
          .where(
            and(
              eq(operations.id, operationId),
              eq(operations.userId, this.userId),
              eq(operations.portfolioId, this.portfolioId),
              eq(operations.status, "open"),
            ),
          )
          .for("update");
        if (!existing) {
          throw new RollRefusal({ ok: false, reason: "not_found" });
        }
        const current = await tx
          .select(FILL_COLUMNS)
          .from(fills)
          .where(
            and(
              eq(fills.operationId, operationId),
              eq(fills.userId, this.userId),
              eq(fills.portfolioId, this.portfolioId),
            ),
          )
          .for("update");
        const expected = new Set(expectedFillIds);
        if (current.length !== expected.size || current.some((row) => !expected.has(row.id))) {
          throw new RollRefusal({ ok: false, reason: "conflict" });
        }

        const repeats = new RecordedRepeats(this.db, this.currentUser, this.portfolio);
        const checked = await repeats.check(
          tx,
          [...closingFills, ...openingFills],
          answers,
          "operation",
        );
        if (!checked.ok) {
          throw new RollRefusal(checked);
        }
        const closing = checked.fills.slice(0, closingFills.length);
        const opening = checked.fills.slice(closingFills.length);

        const stockFills = current.filter((row) => row.assetClass === "stock");
        const nonStockFills = current.filter((row) => row.assetClass !== "stock");

        const insertedClosing =
          closing.length > 0
            ? await tx
                .insert(fills)
                .values(
                  closing.map((fill) => ({
                    ...fill,
                    userId: this.userId,
                    portfolioId: this.portfolioId,
                    operationId,
                  })),
                )
                .returning(FILL_COLUMNS)
            : [];
        const closedPlan = plan([...nonStockFills, ...insertedClosing].map(toFillRecord));
        if (!closedPlan.ok) {
          throw new RollRefusal({ ok: false, reason: closedPlan.reason });
        }
        if (closedPlan.state.status !== "closed") {
          throw new RollRefusal({ ok: false, reason: "not_flat" });
        }

        const insertedOpening = await tx
          .insert(fills)
          .values(
            opening.map((fill) => ({
              ...fill,
              userId: this.userId,
              portfolioId: this.portfolioId,
            })),
          )
          .returning(FILL_COLUMNS);
        const openedPlan = plan([...stockFills, ...insertedOpening].map(toFillRecord));
        if (!openedPlan.ok) {
          throw new RollRefusal({ ok: false, reason: openedPlan.reason });
        }
        if (openedPlan.state.status !== "open") {
          throw new RollRefusal({ ok: false, reason: "conflict" });
        }

        await tx
          .update(operations)
          .set({ status: "closed", closedAt: rolledAt })
          .where(
            and(
              eq(operations.id, operationId),
              eq(operations.userId, this.userId),
              eq(operations.portfolioId, this.portfolioId),
            ),
          );

        const [created] = await tx
          .insert(operations)
          .values({
            ...openedPlan.state,
            userId: this.userId,
            portfolioId: this.portfolioId,
            rolledFromOperationId: operationId,
          })
          .returning({ id: operations.id });
        if (!created) {
          throw new Error("failed to create rolled operation");
        }
        const carriedIds = [
          ...stockFills.map((row) => row.id),
          ...insertedOpening.map((row) => row.id),
        ];
        await tx
          .update(fills)
          .set({ operationId: created.id })
          .where(
            and(
              inArray(fills.id, carriedIds),
              eq(fills.userId, this.userId),
              eq(fills.portfolioId, this.portfolioId),
            ),
          );
        await repeats.replace(tx, checked.replacement);
        await this.markFillsRevised(tx, operationId, "if_revised");
        return created.id;
      });
      return { ok: true, newOperationId };
    } catch (error) {
      if (error instanceof RollRefusal) {
        return error.refusal;
      }
      throw error;
    }
  }
}

// A system read for the nightly proventos step (docs/adr/0091): which stock
// tickers anyone holds a fill of, never who holds them — the same shape as
// watchlist's `watchedTickersOfAnyUser`. Option tickers are excluded by the
// `assetClass` filter itself, not left for the caller to work out.
export async function heldTickersOfAnyUser(db: Database): Promise<Ticker[]> {
  const rows = await db
    .selectDistinct({ ticker: fills.ticker })
    .from(fills)
    .where(eq(fills.assetClass, "stock"))
    .orderBy(fills.ticker);
  // A single row that somehow fails the schema (never expected; `fills.ticker` is written only
  // through `tickerSchema`-validated input) must not throw away every other user's ticker, so
  // this filters rather than parses (docs/adr/0091).
  return rows.flatMap((row) => {
    const parsed = tickerSchema.safeParse(row.ticker);
    return parsed.success ? [parsed.data] : [];
  });
}
