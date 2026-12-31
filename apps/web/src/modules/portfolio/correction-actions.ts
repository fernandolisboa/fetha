"use server";

import { z } from "zod";
import type { Centavos, DecimalString, SessionDate, Ticker } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { quantityInputSchema, refusesQuantity } from "@/lib/format/parse-integer";
import { parseCentavosInput } from "@/lib/format/parse-money";
import { recordAccess } from "@/modules/audit";
import { requireUser, withAuthenticatedAction } from "@/modules/auth";

import { myWritablePortfolio, revalidatePortfolio, withinRateLimit } from "./action-guards";
import { cashCentavos } from "./bookkeeping";
import { factorsVisibleAt } from "./corporate-action-basis";
import { idSchema } from "./id-schema";
import {
  ledgerBasis,
  planCorrection,
  type CorrectionRefusal,
  type FillEdit,
} from "./operation-correction";
import { heldExpiry, planOperation, type OperationState } from "./operation-plan";
import { creditPaperDistributions, paperDistributionCreditsCentavos } from "./paper-distributions";
import { parsePriceInput } from "./parse-price";
import { PortfolioRepository, type FillRecord } from "./portfolio-repository";
import type { PortfolioRef } from "./portfolios-repository";
import {
  corporateActionsByUnderlying,
  datedDistributionsOfStocks,
  hasExpired,
  seriesByHolding,
} from "./portfolio-service";
import { realizedResultOf, type RealizedResult } from "./realized-result";
import type { FillSide, OperationStatus } from "./schema";

const editSchema = z
  .strictObject({
    fillId: idSchema,
    quantity: quantityInputSchema.optional(),
    price: z.string().max(32).optional(),
    costs: z.string().max(32).optional(),
    remove: z.literal(true).optional(),
  })
  .refine((edit) => {
    const changes = [edit.quantity, edit.price, edit.costs].some((value) => value !== undefined);
    return edit.remove ? !changes : changes;
  });

const previewInputSchema = z.strictObject({
  portfolioId: idSchema,
  operationId: idSchema,
  edits: z.array(editSchema).max(500),
});

const correctInputSchema = previewInputSchema.extend({ basis: z.string().length(64) });

export type CorrectionError =
  CorrectionRefusal | "invalid_quantity" | "not_found" | "conflict" | "rate_limited";

export interface CorrectionFill {
  id: string;
  side: FillSide;
  ticker: Ticker;
  quantity: number;
  price: DecimalString;
  costsCentavos: number;
  session: SessionDate;
}

export interface CorrectionPreview {
  basis: string;
  before: {
    status: OperationStatus;
    pendingSettlement: boolean;
    result: RealizedResult | null;
  };
  after: {
    status: "open" | "closed";
    pendingSettlement: boolean;
    result: RealizedResult | null;
    legs: { ticker: Ticker; side: FillSide; quantity: number }[];
  };
  cashChangeCentavos: Centavos;
  editedFills: { before: CorrectionFill; after: CorrectionFill }[];
  undoneSettlementFills: CorrectionFill[];
  takenOutFills: CorrectionFill[];
  rollSource: boolean;
  importedFillEdited: boolean;
}

export type PreviewCorrectionResult =
  { status: "ok"; preview: CorrectionPreview } | { status: "error"; error: CorrectionError };

export type CorrectOperationResult = { status: "ok" } | { status: "error"; error: CorrectionError };

type Parsed<T> = { ok: true; data: T; edits: FillEdit[] } | { ok: false; error: CorrectionError };

function parse<T extends z.infer<typeof previewInputSchema>>(
  schema: z.ZodType<T>,
  input: unknown,
): Parsed<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: refusesQuantity(parsed.error) ? "invalid_quantity" : "invalid_input",
    };
  }
  const edits: FillEdit[] = [];
  for (const { fillId, quantity, price, costs, remove } of parsed.data.edits) {
    const parsedPrice = price === undefined ? undefined : parsePriceInput(price);
    const parsedCosts = costs === undefined ? undefined : parseCentavosInput(costs);
    if (parsedPrice === null || parsedCosts === null) {
      return { ok: false, error: "invalid_input" };
    }
    edits.push({
      fillId,
      ...(quantity === undefined ? {} : { quantity }),
      ...(parsedPrice === undefined ? {} : { price: parsedPrice }),
      ...(parsedCosts === undefined ? {} : { costsCentavos: parsedCosts }),
      ...(remove ? { remove } : {}),
    });
  }
  return { ok: true, data: parsed.data, edits };
}

async function correctionContext(
  user: { id: string },
  portfolio: PortfolioRef,
  operationId: string,
) {
  const db = getDb();
  const repository = new PortfolioRepository(db, user, portfolio);
  const [ledger, operations] = await Promise.all([
    repository.listFills(),
    repository.listOperations(),
  ]);
  const operation = operations.find((candidate) => candidate.id === operationId);
  if (!operation) return null;
  const fills = ledger.filter((fill) => fill.operationId === operation.id);
  const [series, corporateActions] = await Promise.all([
    seriesByHolding(db, fills),
    corporateActionsByUnderlying(db, [
      operation.underlying,
      ...ledger.filter((fill) => fill.assetClass === "stock").map((fill) => fill.ticker),
    ]),
  ]);
  return {
    repository,
    ledger,
    operation,
    fills,
    series,
    corporateActions,
    isRollSource: operations.some((other) => other.rolledFromOperationId === operation.id),
  };
}

function summaryOf({
  id,
  side,
  ticker,
  quantity,
  price,
  costsCentavos,
  session,
}: FillRecord): CorrectionFill {
  return { id, side, ticker, quantity, price, costsCentavos, session };
}

async function cashOf(
  portfolio: PortfolioRef,
  ledger: readonly FillRecord[],
  corporateActions: Awaited<ReturnType<typeof corporateActionsByUnderlying>>,
): Promise<number> {
  const cash = cashCentavos(0, ledger);
  if (portfolio.kind !== "paper") return cash;
  const distributions = await datedDistributionsOfStocks(getDb(), ledger);
  return (
    cash +
    paperDistributionCreditsCentavos(
      creditPaperDistributions(ledger, distributions, todaySaoPauloDate(), corporateActions),
    )
  );
}

async function isPendingSettlement(state: OperationState): Promise<boolean> {
  const expiry = heldExpiry(state);
  return (
    state.status === "open" && expiry !== null && (await hasExpired(getDb(), expiry, nowInstant()))
  );
}

export async function previewCorrectionAction(input: unknown): Promise<PreviewCorrectionResult> {
  const parsed = parse(previewInputSchema, input);
  if (!parsed.ok) {
    return { status: "error", error: parsed.error };
  }
  const { portfolioId, operationId } = parsed.data;
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const portfolio = await myWritablePortfolio(user, portfolioId);
    const context = portfolio && (await correctionContext(user, portfolio, operationId));
    if (!context) {
      return { status: "error" as const, error: "not_found" as const };
    }
    await recordAccess("portfolio_read");
    const { operation, fills, ledger, series, corporateActions, isRollSource } = context;
    const correction = planCorrection({ ...context, edits: parsed.edits });
    if (!correction.ok) {
      return { status: "error" as const, error: correction.reason };
    }

    const { state } = correction;
    const factors = corporateActions.get(operation.underlying) ?? [];
    const resultOf = (
      of: readonly FillRecord[],
      { openedAt, status }: { openedAt: SessionDate; status: OperationStatus },
    ) => (status === "open" ? null : realizedResultOf(of, { openedAt, status }, factors));
    const corrected = new Map(correction.edited.map((fill) => [fill.id, fill]));
    const undone = new Set(correction.undoneIds);
    const after = ledger
      .filter((fill) => !undone.has(fill.id))
      .map((fill) => corrected.get(fill.id) ?? fill);
    const current = planOperation(fills, series, corporateActions);
    const legsToday = (of: readonly FillRecord[]) => {
      const plan = planOperation(
        of,
        series,
        factorsVisibleAt(corporateActions, nowInstant()),
        todaySaoPauloDate(),
      );
      return plan.ok ? plan.state.legs : [];
    };
    const removed = new Set(correction.removedIds);
    return {
      status: "ok" as const,
      preview: {
        basis: ledgerBasis(operation, fills),
        before: {
          status: operation.status,
          pendingSettlement:
            operation.status === "open" && current.ok && (await isPendingSettlement(current.state)),
          result: resultOf(fills, operation),
        },
        after: {
          status: state.status,
          pendingSettlement: await isPendingSettlement(state),
          result: resultOf(correction.remainingFills, state),
          legs: legsToday(correction.remainingFills).map(({ ticker, side, quantity }) => ({
            ticker,
            side,
            quantity,
          })),
        },
        cashChangeCentavos: ((await cashOf(portfolio, after, corporateActions)) -
          (await cashOf(portfolio, ledger, corporateActions))) as Centavos,
        editedFills: fills.flatMap((fill) => {
          const edited = corrected.get(fill.id);
          return edited ? [{ before: summaryOf(fill), after: summaryOf(edited) }] : [];
        }),
        undoneSettlementFills: fills.filter((fill) => undone.has(fill.id)).map(summaryOf),
        takenOutFills: fills.filter((fill) => removed.has(fill.id)).map(summaryOf),
        rollSource: isRollSource,
        importedFillEdited: correction.edited.some((fill) => fill.source === "b3_import"),
      },
    };
  });
}

export async function correctOperationAction(input: unknown): Promise<CorrectOperationResult> {
  const parsed = parse(correctInputSchema, input);
  if (!parsed.ok) {
    return { status: "error", error: parsed.error };
  }
  const { portfolioId, operationId, basis } = parsed.data;
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const portfolio = await myWritablePortfolio(user, portfolioId);
    const context = portfolio && (await correctionContext(user, portfolio, operationId));
    if (!context) {
      return { status: "error" as const, error: "not_found" as const };
    }
    const { repository, series, corporateActions } = context;
    const result = await repository.correct(operationId, basis, (locked) =>
      planCorrection({ ...locked, series, corporateActions, edits: parsed.edits }),
    );
    revalidatePortfolio();
    return result.ok
      ? { status: "ok" as const }
      : { status: "error" as const, error: result.reason };
  });
}
