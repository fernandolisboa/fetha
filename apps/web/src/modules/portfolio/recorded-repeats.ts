import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  centavosSchema,
  decimalStringSchema,
  sessionDateSchema,
  tickerSchema,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";

import type { Database, Transaction } from "@/db/client";
import { UserScopedRepository, type ScopedUser } from "@/lib/user-scoped-repository";

import { findRepeats, type Repeat } from "./b3-import/import-repeats";
import type { ReviewRepeat } from "./import-repository";
import { lockPortfolio } from "./portfolio-lock";
import type { NewFill } from "./portfolio-repository";
import type { PortfolioRef } from "./portfolios-repository";
import {
  importKeySchema,
  namesUnknownRepeat,
  repeatsDigest,
  type RepeatAnswers,
} from "./repeat-answers";
import { fillImportLinks, fills, operations } from "./schema";

// `standalone` writes leave a matched fill that is already in an operation where it is and drop
// the typed one; `operation` writes need the fill in their own operation, so they are refused
// (ADR-0021).
export type RecordMode = "standalone" | "operation";

export interface RepeatOperation {
  id: string;
  underlying: Ticker;
  openedAt: SessionDate;
}

export interface RecordReviewRepeat extends ReviewRepeat {
  operations: RepeatOperation[];
}

export interface RecordReview {
  basis: string;
  repeats: RecordReviewRepeat[];
  changed: boolean;
}

export type RepeatRefusal =
  | { ok: false; reason: "review"; review: RecordReview }
  | { ok: false; reason: "invalid_input" }
  | { ok: false; reason: "repeat_in_operation" };

export type IdentifiedFill = NewFill & { id: string };

export interface Replacement {
  links: { importKey: string; fillId: string }[];
  storedIds: string[];
}

export type RepeatCheck =
  { ok: true; fills: IdentifiedFill[]; replacement: Replacement } | RepeatRefusal;

type StoredFill = Awaited<ReturnType<RecordedRepeats["storedCandidates"]>>[number];

export class RecordedRepeats extends UserScopedRepository {
  constructor(
    db: Database,
    user: ScopedUser,
    private readonly portfolio: PortfolioRef,
  ) {
    super(db, user);
  }

  async check(
    tx: Transaction,
    newFills: readonly NewFill[],
    answers: RepeatAnswers,
    mode: RecordMode,
  ): Promise<RepeatCheck> {
    const identified = newFills.map((fill) => ({ ...fill, id: crypto.randomUUID() }));
    const untouched = { links: [], storedIds: [] };
    if (this.portfolio.kind === "paper") {
      return { ok: true, fills: identified, replacement: untouched };
    }
    await lockPortfolio(tx, this.userId, this.portfolio.id);
    const stored = await this.storedCandidates(tx, newFills);
    const storedByKey = new Map(stored.map((fill) => [fill.importKey, fill]));
    const typed = newFills.map((fill, index) => ({ ...fill, id: String(index) }));
    const repeats = findRepeats(stored, typed);
    const basis = repeatsDigest(
      repeats,
      (importKey) => storedByKey.get(importKey),
      (index) => index,
      [
        newFills.map((fill) => [
          fill.session,
          fill.side,
          fill.ticker,
          fill.quantity,
          fill.price,
          fill.costsCentavos,
        ]),
      ],
    );
    // An answer about repeats that are all gone writes nothing either: it may be the second send
    // of a "same trade" answer already acted on, which would record the trade twice. A second send
    // of "two trades" still finds its repeats and is not caught.
    const gone = repeats.length === 0 && answers.basis !== null;
    if (gone || (repeats.length > 0 && answers.basis !== basis)) {
      return {
        ok: false,
        reason: "review",
        review: {
          basis,
          repeats: await this.reviewOf(tx, repeats, storedByKey, typed),
          changed: answers.basis !== null,
        },
      };
    }
    if (namesUnknownRepeat(answers.different, repeats)) {
      return { ok: false, reason: "invalid_input" };
    }

    const different = new Set(answers.different);
    const replacement: Replacement = { links: [], storedIds: [] };
    const left = new Set<number>();
    for (const repeat of repeats) {
      if (different.has(repeat.id)) continue;
      const matched = repeat.rowKeys.flatMap((key) => storedByKey.get(key) ?? []);
      const indexes = repeat.fillIds.map(Number);
      if (matched.some((fill) => fill.operationId !== null)) {
        if (mode === "operation") return { ok: false, reason: "repeat_in_operation" };
        for (const index of indexes) left.add(index);
        continue;
      }
      for (const { id, importKey } of matched) {
        replacement.storedIds.push(id);
        for (const index of indexes) {
          const fillId = identified[index]?.id;
          if (fillId) replacement.links.push({ importKey, fillId });
        }
      }
    }
    return {
      ok: true,
      fills: identified.filter((_, index) => !left.has(index)),
      replacement,
    };
  }

  // Runs after the inserts, which the links reference.
  async replace(tx: Transaction, { links, storedIds }: Replacement): Promise<void> {
    if (storedIds.length === 0) return;
    await tx
      .insert(fillImportLinks)
      .values(links.map((link) => ({ ...link, userId: this.userId })));
    const deleted = await tx
      .delete(fills)
      .where(
        and(
          inArray(fills.id, storedIds),
          eq(fills.userId, this.userId),
          eq(fills.portfolioId, this.portfolio.id),
          isNull(fills.operationId),
        ),
      )
      .returning({ id: fills.id });
    if (deleted.length !== storedIds.length) {
      throw new Error("an imported fill changed while it was being replaced");
    }
  }

  private async storedCandidates(tx: Transaction, newFills: readonly NewFill[]) {
    if (newFills.length === 0) return [];
    const candidates = and(
      eq(fills.userId, this.userId),
      eq(fills.portfolioId, this.portfolio.id),
      eq(fills.source, "b3_import"),
      isNotNull(fills.importKey),
      inArray(fills.session, [...new Set(newFills.map((fill) => fill.session))]),
      inArray(fills.ticker, [...new Set(newFills.map((fill) => fill.ticker))]),
    );
    // Only the ungrouped ones may be deleted. A grouped one is another operation's row, which
    // every other write locks only after that operation.
    await tx
      .select({ id: fills.id })
      .from(fills)
      .where(and(candidates, isNull(fills.operationId)))
      .for("update");
    const rows = await tx
      .select({
        id: fills.id,
        importKey: fills.importKey,
        session: fills.session,
        side: fills.side,
        ticker: fills.ticker,
        quantity: fills.quantity,
        price: fills.price,
        costsCentavos: fills.costsCentavos,
        operationId: fills.operationId,
      })
      .from(fills)
      .where(candidates)
      .orderBy(sql`${fills.operationId} is not null`, asc(fills.session), asc(fills.seq));
    return rows.map((row) => ({
      ...row,
      importKey: importKeySchema.parse(row.importKey),
      session: sessionDateSchema.parse(row.session),
      ticker: tickerSchema.parse(row.ticker),
      price: decimalStringSchema.parse(row.price),
      costsCentavos: centavosSchema.parse(row.costsCentavos),
    }));
  }

  private async reviewOf(
    tx: Transaction,
    repeats: readonly Repeat[],
    storedByKey: ReadonlyMap<string, StoredFill>,
    typed: readonly (NewFill & { id: string })[],
  ): Promise<RecordReviewRepeat[]> {
    const matched = repeats.map((repeat) =>
      repeat.rowKeys.flatMap((key) => storedByKey.get(key) ?? []),
    );
    const operationIds = [
      ...new Set(matched.flat().flatMap((fill) => (fill.operationId ? [fill.operationId] : []))),
    ];
    const held =
      operationIds.length === 0
        ? []
        : await tx
            .select({
              id: operations.id,
              underlying: operations.underlying,
              openedAt: operations.openedAt,
            })
            .from(operations)
            .where(
              and(
                inArray(operations.id, operationIds),
                eq(operations.userId, this.userId),
                eq(operations.portfolioId, this.portfolio.id),
              ),
            );
    return repeats.map((repeat, position) => {
      const stored = matched[position] ?? [];
      return {
        id: repeat.id,
        stored: stored.map(({ session, side, ticker, quantity, price, costsCentavos }) => ({
          date: session,
          side,
          ticker,
          quantity,
          price,
          costsCentavos,
        })),
        incoming: repeat.fillIds.flatMap((id) => {
          const fill = typed[Number(id)];
          return fill ? [{ quantity: fill.quantity, price: fill.price }] : [];
        }),
        operations: held
          .filter((operation) => stored.some((fill) => fill.operationId === operation.id))
          .map((operation) => ({
            id: operation.id,
            underlying: tickerSchema.parse(operation.underlying),
            openedAt: sessionDateSchema.parse(operation.openedAt),
          })),
      };
    });
  }
}
