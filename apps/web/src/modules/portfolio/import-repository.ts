import { createHash } from "node:crypto";

import { and, asc, eq, inArray, isNotNull, isNull, notExists } from "drizzle-orm";
import {
  decimalStringSchema,
  sessionDateSchema,
  tickerSchema,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";

import type { Database, Transaction } from "@/db/client";
import { UserScopedRepository, type ScopedUser } from "@/lib/user-scoped-repository";

import { findRepeats, type Repeat, type RepeatTypedFill } from "./b3-import/import-repeats";
import { PortfolioRepository, type NewFill } from "./portfolio-repository";
import type { PortfolioRef } from "./portfolios-repository";
import { fillImportLinks, fills, portfolios, type FillSide } from "./schema";

const CHUNK = 1000;

export interface ImportRow extends NewFill {
  importKey: string;
}

export interface ImportAnswers {
  // Fingerprint of the repeats the user was shown.
  basis: string | null;
  // Repeats the user said are not the same trade.
  different: readonly string[];
  // Rows of deleted fills the user asked back.
  restore: readonly string[];
}

export interface RepeatFill {
  date: SessionDate;
  side: FillSide;
  ticker: Ticker;
  quantity: number;
  price: DecimalString;
  costsCentavos: number;
}

export interface ReviewRepeat {
  id: string;
  fills: RepeatFill[];
  rows: { quantity: number; price: DecimalString }[];
}

export interface DeletedRow {
  importKey: string;
  date: SessionDate;
  side: FillSide;
  ticker: Ticker;
  quantity: number;
  price: DecimalString;
}

export type ImportOutcome =
  | { status: "review"; basis: string; repeats: ReviewRepeat[]; changed: boolean }
  | { status: "invalid" }
  | { status: "ok"; inserted: number; matched: number; deleted: DeletedRow[] };

type TypedFill = RepeatTypedFill & { costsCentavos: number };

function fingerprint(repeats: readonly Repeat[], typed: ReadonlyMap<string, TypedFill>): string {
  const content = [...repeats]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((repeat) => [
      repeat.id,
      repeat.rowKeys,
      repeat.fillIds.map((id) => {
        const fill = typed.get(id);
        return [
          id,
          fill?.session,
          fill?.side,
          fill?.ticker,
          fill?.quantity,
          fill?.price,
          fill?.costsCentavos,
        ];
      }),
    ]);
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export class FillImportRepository extends UserScopedRepository {
  constructor(
    db: Database,
    user: ScopedUser,
    private readonly portfolio: PortfolioRef,
  ) {
    super(db, user);
  }

  // ADR-0021: writes nothing while there is a possible repeat the user has not answered about,
  // as it stands now. The portfolio row lock serialises this with other imports and deletions.
  async import(rows: readonly ImportRow[], answers: ImportAnswers): Promise<ImportOutcome> {
    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: portfolios.id })
        .from(portfolios)
        .where(and(eq(portfolios.id, this.portfolio.id), eq(portfolios.userId, this.userId)))
        .for("no key update");

      const { known, deletedKeys } = await this.knownKeys(tx);
      const restore = new Set(answers.restore);
      const isRestored = (row: ImportRow) =>
        deletedKeys.has(row.importKey) && restore.has(row.importKey);
      const fresh = rows.filter((row) => !known.has(row.importKey) || isRestored(row));
      const deleted = rows.filter((row) => deletedKeys.has(row.importKey) && !isRestored(row));

      const typed = await this.typedCandidates(tx);
      const repeats = findRepeats(fresh, [...typed.values()]);
      const basis = fingerprint(repeats, typed);
      if (repeats.length > 0 && answers.basis !== basis) {
        return {
          status: "review",
          basis,
          repeats: this.reviewOf(repeats, fresh, typed),
          changed: answers.basis !== null,
        };
      }
      const different = new Set(answers.different);
      const ids = new Set(repeats.map((repeat) => repeat.id));
      // A stale review whose repeats are all gone has nothing left to answer about.
      const stale = answers.basis !== null && repeats.length === 0;
      if (!stale && [...different].some((id) => !ids.has(id))) {
        return { status: "invalid" };
      }

      const links = repeats
        .filter((repeat) => !different.has(repeat.id))
        .flatMap((repeat) =>
          repeat.rowKeys.flatMap((importKey) =>
            repeat.fillIds.map((fillId) => ({ userId: this.userId, importKey, fillId })),
          ),
        );
      const matched = new Set(links.map((link) => link.importKey));
      const restored = fresh.filter(isRestored).map((row) => row.importKey);
      for (let start = 0; start < restored.length; start += CHUNK) {
        await tx
          .delete(fillImportLinks)
          .where(
            and(
              eq(fillImportLinks.userId, this.userId),
              isNull(fillImportLinks.fillId),
              inArray(fillImportLinks.importKey, restored.slice(start, start + CHUNK)),
            ),
          );
      }
      for (let start = 0; start < links.length; start += CHUNK) {
        await tx.insert(fillImportLinks).values(links.slice(start, start + CHUNK));
      }
      const { inserted } = await new PortfolioRepository(
        this.db,
        this.currentUser,
        this.portfolio,
      ).insertFills(
        fresh.filter((row) => !matched.has(row.importKey)),
        tx,
      );

      return {
        status: "ok",
        inserted,
        matched: matched.size,
        deleted: deleted.map((row) => ({
          importKey: row.importKey,
          date: row.session,
          side: row.side,
          ticker: row.ticker,
          quantity: row.quantity,
          price: row.price,
        })),
      };
    });
  }

  // Keys are unique per user, across portfolios, as `fills.import_key` is.
  private async knownKeys(
    tx: Transaction,
  ): Promise<{ known: Set<string>; deletedKeys: Set<string> }> {
    const imported = await tx
      .select({ importKey: fills.importKey })
      .from(fills)
      .where(and(eq(fills.userId, this.userId), isNotNull(fills.importKey)));
    const links = await tx
      .select({ importKey: fillImportLinks.importKey, fillId: fillImportLinks.fillId })
      .from(fillImportLinks)
      .where(eq(fillImportLinks.userId, this.userId));
    const known = new Set<string>();
    for (const row of imported) if (row.importKey) known.add(row.importKey);
    const deletedKeys = new Set<string>();
    for (const link of links) {
      known.add(link.importKey);
      if (link.fillId === null) deletedKeys.add(link.importKey);
    }
    return { known, deletedKeys };
  }

  // Fills typed by hand that no row of an earlier import already stands for.
  private async typedCandidates(tx: Transaction): Promise<Map<string, TypedFill>> {
    const rows = await tx
      .select({
        id: fills.id,
        session: fills.session,
        ticker: fills.ticker,
        side: fills.side,
        quantity: fills.quantity,
        price: fills.price,
        costsCentavos: fills.costsCentavos,
      })
      .from(fills)
      .where(
        and(
          eq(fills.userId, this.userId),
          eq(fills.portfolioId, this.portfolio.id),
          eq(fills.source, "manual"),
          notExists(
            tx
              .select({ id: fillImportLinks.id })
              .from(fillImportLinks)
              .where(
                and(eq(fillImportLinks.fillId, fills.id), eq(fillImportLinks.userId, this.userId)),
              ),
          ),
        ),
      )
      .orderBy(asc(fills.session), asc(fills.seq));
    return new Map(
      rows.map((row) => [
        row.id,
        {
          ...row,
          session: sessionDateSchema.parse(row.session),
          ticker: tickerSchema.parse(row.ticker),
          price: decimalStringSchema.parse(row.price),
        },
      ]),
    );
  }

  private reviewOf(
    repeats: readonly Repeat[],
    rows: readonly ImportRow[],
    typed: ReadonlyMap<string, TypedFill>,
  ): ReviewRepeat[] {
    const rowsByKey = new Map(rows.map((row) => [row.importKey, row]));
    return repeats.map((repeat) => ({
      id: repeat.id,
      fills: repeat.fillIds.flatMap((id) => {
        const fill = typed.get(id);
        if (!fill) return [];
        const { session, side, ticker, quantity, price, costsCentavos } = fill;
        return [{ date: session, side, ticker, quantity, price, costsCentavos }];
      }),
      rows: repeat.rowKeys.flatMap((key) => {
        const row = rowsByKey.get(key);
        return row ? [{ quantity: row.quantity, price: row.price }] : [];
      }),
    }));
  }
}
