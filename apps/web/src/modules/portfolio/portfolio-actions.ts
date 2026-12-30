"use server";

import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import {
  sessionDateSchema,
  tickerSchema,
  type DecimalString,
  type SessionDate,
} from "@fetha/contracts";
import type { SettlementProposal } from "@fetha/engine";

import { getDb } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { quantityInputSchema, refusesQuantity } from "@/lib/format/parse-integer";
import { parseCentavosInput } from "@/lib/format/parse-money";
import { recordAccess } from "@/modules/audit";
import { requireUser, withAuthenticatedAction } from "@/modules/auth";
import { optionSeriesForFills, seriesKey, tradingSessionForDate } from "@/modules/market-data";

import { myWritablePortfolio, revalidatePortfolio, withinRateLimit } from "./action-guards";
import { holdingKey, type LedgerFill } from "./bookkeeping";
import { FillDeletionRepository } from "./fill-deletion-repository";
import { parseNegotiationRows, type SkipReason } from "./b3-import/parse-negotiation";
import { readFirstSheet } from "./b3-import/read-xlsx";
import {
  entrySourceFor,
  isBlankAmount,
  parseFillAmounts,
  resolveFillInstrument,
} from "./fill-validation";
import { idSchema } from "./id-schema";
import {
  FillImportRepository,
  type DeletedRow,
  type ImportRow,
  type ReviewRepeat,
} from "./import-repository";
import { removeIndexStockLegs } from "./import-index-refusal";
import { ledgerBasis } from "./operation-correction";
import { factorsVisibleAt } from "./corporate-action-basis";
import { planOperation, type SeriesByHolding } from "./operation-plan";
import { paperFillCosts, paperSettlementCosts } from "./paper-costs";
import { parsePriceInput } from "./parse-price";
import {
  isPaperEntrySession,
  paperBookingSession,
  paperEntryWindow,
  paperFillDefaults,
  paperInstrument,
  referenceCloseIsCurrent,
  type LastClose,
} from "./paper-entry";
import { PortfolioRepository } from "./portfolio-repository";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";
import { importKeySchema, repeatAnswersSchema } from "./repeat-answers";
import { recordedReview, type RecordReviewResult } from "./review-result";
import { portfolioHref } from "./tab-links";
import {
  corporateActionsByUnderlying,
  hasExpired,
  insertRecordedFills,
  loadPortfolio,
  proposeSettlementFor,
  seriesByHolding,
} from "./portfolio-service";
import {
  acceptProposal,
  closingQuantities,
  planSettlement,
  type LegChoice,
  type ShownSettlementLeg,
} from "./settlement-plan";

function underlyingOfFill(fill: LedgerFill, series: SeriesByHolding): string | null {
  return fill.assetClass === "stock"
    ? fill.ticker
    : (series.get(holdingKey(fill.ticker, fill.expiry))?.underlying ?? null);
}

// ADR-0021 item 7: a year of B3 trades is a few dozen kilobytes.
const MAX_IMPORT_BYTES = 1024 * 1024;

// A sheet holds at most 20,000 rows, so no answer list is longer.
const importKeyListSchema = z
  .string()
  .transform((value, context) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      context.addIssue({ code: "custom" });
      return z.NEVER;
    }
  })
  .pipe(z.array(importKeySchema).max(20_000));

const importAnswersSchema = z.strictObject({
  basis: importKeySchema.nullable(),
  different: importKeyListSchema.nullable(),
  restore: importKeyListSchema.nullable(),
});

export type ImportFillsResult =
  | {
      status: "ok";
      inserted: number;
      alreadyImported: number;
      matched: number;
      deleted: DeletedRow[];
      skipped: Record<SkipReason | "index_stock_leg", number>;
    }
  | { status: "review"; basis: string; repeats: ReviewRepeat[]; changed: boolean }
  | {
      status: "error";
      error:
        "no_file" | "too_large" | "not_xlsx" | "missing_columns" | "rate_limited" | "invalid_input";
    }
  | { status: "error"; error: "invalid_row"; row: number };

export type PortfolioActionResult =
  | { status: "ok" }
  | {
      status: "error";
      error:
        | "invalid_input"
        | "invalid_quantity"
        | "unknown_instrument"
        | "not_found"
        | "conflict"
        | "has_decisions"
        | "fills_unavailable"
        | "operation_unavailable"
        | "unknown_series"
        | "mixed_underlyings"
        | "mixed_expiries"
        | "mixed_backdated"
        | "empty"
        | "no_proposal"
        | "invalid_choice"
        | "not_a_session"
        | "rate_limited"
        | "index_stock_leg"
        | "unpriced"
        | "not_paper_session"
        | "price_required"
        | "costs_required"
        | "repeat_in_operation";
    };

export type RecordFillResult = PortfolioActionResult | RecordReviewResult;

async function optionExpiries(
  fills: readonly { ticker: string; session: SessionDate; assetClass: string }[],
): Promise<Map<string, SessionDate>> {
  const options = fills.filter((fill) => fill.assetClass === "option");
  const resolved = await optionSeriesForFills(getDb(), options);
  const expiries = new Map<string, SessionDate>();
  for (const [key, series] of resolved) {
    expiries.set(key, sessionDateSchema.parse(series.expiry));
  }
  return expiries;
}

export async function importFillsAction(formData: FormData): Promise<ImportFillsResult> {
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/import"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const answers = importAnswersSchema.safeParse({
      basis: formData.get("basis"),
      different: formData.get("different"),
      restore: formData.get("restore"),
    });
    if (!answers.success) {
      return { status: "error" as const, error: "invalid_input" as const };
    }
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { status: "error" as const, error: "no_file" as const };
    }
    if (file.size > MAX_IMPORT_BYTES) {
      return { status: "error" as const, error: "too_large" as const };
    }
    const sheet = readFirstSheet(new Uint8Array(await file.arrayBuffer()));
    if (!sheet.ok) {
      return { status: "error" as const, error: "not_xlsx" as const };
    }
    const parsed = parseNegotiationRows(sheet.rows);
    if (!parsed.ok) {
      return parsed.error === "invalid_row"
        ? { status: "error" as const, error: "invalid_row" as const, row: parsed.row }
        : { status: "error" as const, error: "missing_columns" as const };
    }

    const { importable: importableFills, indexStockLegSkipped } = removeIndexStockLegs(
      parsed.fills,
    );

    const expiries = await optionExpiries(importableFills);
    const rows: ImportRow[] = importableFills.map((fill) => ({
      ticker: fill.ticker,
      assetClass: fill.assetClass,
      side: fill.side,
      quantity: fill.quantity,
      price: fill.price,
      session: fill.session,
      costsCentavos: 0,
      expiry:
        fill.assetClass === "option"
          ? (expiries.get(seriesKey(fill.ticker, fill.session)) ?? null)
          : null,
      source: "b3_import",
      importKey: fill.importKey,
    }));
    // B3's export is the real portfolio's ledger only (docs/adr/0085 "Paper fills").
    const real = await new PortfoliosRepository(getDb(), user).real();
    const outcome = await new FillImportRepository(getDb(), user, real).import(rows, {
      basis: answers.data.basis,
      different: answers.data.different ?? [],
      restore: answers.data.restore ?? [],
    });
    if (outcome.status === "invalid") {
      return { status: "error" as const, error: "invalid_input" as const };
    }
    if (outcome.status === "review") {
      await recordAccess("portfolio_read");
      return outcome;
    }
    const repository = new PortfolioRepository(getDb(), user, real);
    const unresolved = (await repository.listFills()).filter(
      (fill) => fill.assetClass === "option" && fill.expiry === null,
    );
    const resolved = await optionExpiries(unresolved);
    await repository.resolveExpiries(
      unresolved.flatMap((fill) => {
        const expiry = resolved.get(seriesKey(fill.ticker, fill.session));
        return expiry ? [{ id: fill.id, expiry }] : [];
      }),
    );
    revalidatePortfolio();
    return {
      ...outcome,
      alreadyImported: rows.length - outcome.inserted - outcome.matched - outcome.deleted.length,
      skipped: { ...parsed.skipped, index_stock_leg: indexStockLegSkipped },
    };
  });
}

const recordFillInputSchema = z.strictObject({
  portfolioId: idSchema,
  ticker: z.string().trim().toUpperCase().pipe(tickerSchema),
  side: z.enum(["buy", "sell"]),
  quantity: quantityInputSchema,
  price: z.string(),
  session: sessionDateSchema,
  costs: z.string(),
  repeats: repeatAnswersSchema.optional(),
});

// A fill entered by hand (ADR-0021 item 8). In a paper portfolio (docs/adr/0085 "Paper fills")
// the session is the latest closed one or today; a blank price defaults to the reference close
// only while no newer session has opened, and blank costs to the cost model's at the fill's price.
export async function recordFillAction(input: unknown): Promise<RecordFillResult> {
  const parsed = recordFillInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      error: refusesQuantity(parsed.error) ? "invalid_quantity" : "invalid_input",
    };
  }
  const { portfolioId, ticker, side, quantity, session } = parsed.data;
  if (session > todaySaoPauloDate()) {
    return { status: "error", error: "invalid_input" };
  }
  const priceBlank = isBlankAmount(parsed.data.price);
  const costsBlank = isBlankAmount(parsed.data.costs);
  const amounts = parseFillAmounts({
    price: priceBlank ? "1" : parsed.data.price,
    costs: costsBlank ? "0" : parsed.data.costs,
  });
  if (!amounts) {
    return { status: "error", error: "invalid_input" };
  }

  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const db = getDb();
    const portfolio = await myWritablePortfolio(user, portfolioId);
    if (!portfolio) {
      return { status: "error" as const, error: "not_found" as const };
    }
    if (portfolio.kind === "real" && priceBlank) {
      return { status: "error" as const, error: "invalid_input" as const };
    }
    if (portfolio.kind === "real" && costsBlank) {
      return { status: "error" as const, error: "costs_required" as const };
    }
    // A fill dated on a day the market has not opened yet would open an
    // operation after the mark session, which the engine refuses outright.
    const tradingSession = await tradingSessionForDate(db, session);
    if (!tradingSession || new Date(tradingSession.open) > new Date(nowInstant())) {
      return { status: "error" as const, error: "not_a_session" as const };
    }
    if (portfolio.kind === "paper") {
      const window = await paperEntryWindow(db);
      if (!window || !isPaperEntrySession(window, session)) {
        return { status: "error" as const, error: "not_paper_session" as const };
      }
      if (priceBlank && !referenceCloseIsCurrent(window)) {
        return { status: "error" as const, error: "price_required" as const };
      }
      if (priceBlank) {
        const defaults = await paperFillDefaults(db, { ticker, side, quantity }, window);
        if (!defaults.ok) {
          return { status: "error" as const, error: defaults.reason };
        }
        if (defaults.defaults.price === null) {
          return { status: "error" as const, error: "price_required" as const };
        }
        amounts.price = defaults.defaults.price;
        if (costsBlank) {
          amounts.costsCentavos = paperFillCosts(
            defaults.assetClass,
            side,
            amounts.price,
            quantity,
          );
        }
      } else if (costsBlank) {
        // The user's own price needs no reference close, so a stale or untraded series still
        // gets the cost model's charge at that price, read on the session the fill books.
        const instrument = await paperInstrument(db, ticker, paperBookingSession(window));
        if (!instrument) {
          return { status: "error" as const, error: "unknown_instrument" as const };
        }
        amounts.costsCentavos = paperFillCosts(
          instrument.assetClass,
          side,
          amounts.price,
          quantity,
        );
      }
    }
    const resolved = await resolveFillInstrument(
      db,
      session,
      { ticker, side, quantity, ...amounts },
      entrySourceFor(portfolio),
    );
    if (!resolved.ok) {
      return { status: "error" as const, error: resolved.reason };
    }
    const recorded = await db.transaction((tx) =>
      insertRecordedFills(db, tx, user, portfolio, [resolved.fill], parsed.data.repeats),
    );
    if (!recorded.ok) {
      return recorded.reason === "review"
        ? recordedReview(recorded.review)
        : { status: "error" as const, error: recorded.reason };
    }
    revalidatePortfolio();
    return { status: "ok" as const };
  });
}

const paperFillDefaultsInputSchema = z.strictObject({
  portfolioId: idSchema,
  ticker: z.string().trim().toUpperCase().pipe(tickerSchema),
  side: z.enum(["buy", "sell"]),
  quantity: quantityInputSchema,
});

export type PaperFillDefaultsActionResult =
  | {
      status: "ok";
      session: SessionDate;
      price: DecimalString | null;
      costsCentavos: number | null;
      lastClose: LastClose | null;
    }
  | {
      status: "error";
      error:
        | "invalid_input"
        | "invalid_quantity"
        | "not_found"
        | "rate_limited"
        | "no_session"
        | "unknown_instrument"
        | "unpriced";
    };

// What the paper fill dialog shows before the user overrides anything (docs/adr/0085 "Paper
// fills"): no price at all once today's session has opened, only the last close as a hint.
export async function paperFillDefaultsAction(
  input: unknown,
): Promise<PaperFillDefaultsActionResult> {
  const parsed = paperFillDefaultsInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      error: refusesQuantity(parsed.error) ? "invalid_quantity" : "invalid_input",
    };
  }
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const db = getDb();
    const portfolio = await myWritablePortfolio(user, parsed.data.portfolioId);
    if (portfolio?.kind !== "paper") {
      return { status: "error" as const, error: "not_found" as const };
    }
    const window = await paperEntryWindow(db);
    if (!window) {
      return { status: "error" as const, error: "no_session" as const };
    }
    const { ticker, side, quantity } = parsed.data;
    const defaults = await paperFillDefaults(db, { ticker, side, quantity }, window);
    if (!defaults.ok) {
      return { status: "error" as const, error: defaults.reason };
    }
    return { status: "ok" as const, ...defaults.defaults };
  });
}

const targetInputSchema = z.strictObject({ portfolioId: idSchema, id: idSchema });

export async function deleteFillAction(input: unknown): Promise<PortfolioActionResult> {
  const parsed = targetInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid_input" };
  }
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const portfolio = await myWritablePortfolio(user, parsed.data.portfolioId);
    if (!portfolio) {
      return { status: "error" as const, error: "not_found" as const };
    }
    const deleted = await new FillDeletionRepository(getDb(), user, portfolio).deleteUnassigned(
      parsed.data.id,
    );
    revalidatePortfolio();
    return deleted
      ? { status: "ok" as const }
      : { status: "error" as const, error: "not_found" as const };
  });
}

const groupInputSchema = z.strictObject({
  portfolioId: idSchema,
  fillIds: z.array(idSchema).min(1).max(500),
  operationId: idSchema.nullable(),
});

export async function groupFillsAction(input: unknown): Promise<PortfolioActionResult> {
  const parsed = groupInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid_input" };
  }
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const db = getDb();
    const portfolio = await myWritablePortfolio(user, parsed.data.portfolioId);
    if (!portfolio) {
      return { status: "error" as const, error: "not_found" as const };
    }
    const repository = new PortfolioRepository(db, user, portfolio);
    const ownFills = await repository.listFills();
    const series = await seriesByHolding(db, ownFills);
    // #271: every path that nets fills into legs resolves its
    // corporate-action factors the same way; a new grouping does not know its underlying until
    // `planOperation` itself resolves it, so the whole map is batched up front.
    const corporateActions = await corporateActionsByUnderlying(
      db,
      ownFills.map((fill) => underlyingOfFill(fill, series)),
    );
    const result = await repository.group(parsed.data.operationId, parsed.data.fillIds, (fills) => {
      const plan = planOperation(fills, series, corporateActions);
      if (!plan.ok) {
        return plan;
      }
      const { underlying, expiry, openedAt, status, closedAt } = plan.state;
      return { ok: true, state: { underlying, expiry, openedAt, status, closedAt } };
    });
    revalidatePortfolio();
    return result.ok
      ? { status: "ok" as const }
      : { status: "error" as const, error: result.reason };
  });
}

export async function ungroupOperationAction(input: unknown): Promise<PortfolioActionResult> {
  const parsed = targetInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid_input" };
  }
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const portfolio = await myWritablePortfolio(user, parsed.data.portfolioId);
    if (!portfolio) {
      return { status: "error" as const, error: "not_found" as const };
    }
    const result = await new PortfolioRepository(getDb(), user, portfolio).ungroup(parsed.data.id);
    revalidatePortfolio();
    return result.ok
      ? { status: "ok" as const }
      : { status: "error" as const, error: result.reason };
  });
}

// Ungroup from the operation's own page. The redirect answers in place of the page's re-render,
// which would be a 404 for the operation that no longer exists.
export async function ungroupOperationAndLeaveAction(
  input: unknown,
): Promise<PortfolioActionResult> {
  const result = await ungroupOperationAction(input);
  if (result.status !== "ok") return result;
  const { portfolioId } = targetInputSchema.parse(input);
  const user = await requireUser();
  const portfolio = await new PortfoliosRepository(getDb(), user).resolve(portfolioId);
  redirect(portfolio ? portfolioHref(portfolio) : "/carteira", RedirectType.replace);
}

const settlementInputSchema = z.strictObject({
  portfolioId: idSchema,
  operationId: idSchema,
  basis: z.string().min(1).max(64),
  choices: z
    .array(
      z.strictObject({
        ticker: tickerSchema,
        outcome: z.enum(["exercised", "assigned", "expired_worthless"]),
        price: z.string(),
        costs: z.string(),
        // #271: the delivered quantity the dialog showed, checked against
        // what the server recomputes before settling.
        quantity: z.int().positive(),
        // ADR-0062: the cash-settled leg's own cash flow the dialog showed, checked against the
        // recomputed proposal below, the same guard the quantity above already has. Null for a
        // physically-settled leg.
        cashSettlementValue: z.int().nullable(),
      }),
    )
    .max(8),
});

// The proposal is recomputed here from the stored fills, never taken from
// the client: the user's input is only each leg's outcome, price and costs.
export async function confirmSettlementAction(input: unknown): Promise<PortfolioActionResult> {
  const parsed = settlementInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid_input" };
  }
  const typed: (Omit<LegChoice, "costsCentavos"> & { costsCentavos: number | null })[] = [];
  for (const choice of parsed.data.choices) {
    const price = parsePriceInput(choice.price, { allowZero: true });
    const blank = isBlankAmount(choice.costs);
    const costs = blank ? null : parseCentavosInput(choice.costs);
    if (price === null || (!blank && costs === null)) {
      return { status: "error", error: "invalid_input" };
    }
    typed.push({ ticker: choice.ticker, outcome: choice.outcome, price, costsCentavos: costs });
  }

  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const portfolio = await myWritablePortfolio(user, parsed.data.portfolioId);
    if (!portfolio) {
      return { status: "error" as const, error: "not_found" as const };
    }
    const costsMissing = typed.some(
      (choice) => choice.outcome !== "expired_worthless" && choice.costsCentavos === null,
    );
    if (portfolio.kind === "real" && costsMissing) {
      return { status: "error" as const, error: "costs_required" as const };
    }
    // What is still blank here is a worthless leg, charged nothing, or a paper delivery, charged
    // by the cost model (docs/adr/0085 "Settlement").
    const result = await settleOperation(
      user,
      portfolio,
      parsed.data.operationId,
      parsed.data.basis,
      (proposal, closing) => ({
        choices: typed.map((choice) => ({
          ...choice,
          costsCentavos:
            choice.costsCentavos ??
            paperSettlementCosts(
              choice.outcome,
              choice.price,
              closing.get(choice.ticker) ?? 0,
              proposal.legs.some(
                (leg) => leg.leg.ticker === choice.ticker && leg.cashSettlementValue !== null,
              ),
            ),
        })),
        shown: parsed.data.choices,
      }),
    );
    // A refusal must leave the page as it is: revalidating would unmount the dialog that shows it.
    if (result.status === "ok") revalidatePortfolio();
    return result;
  });
}

type ChooseSettlement = (
  proposal: SettlementProposal,
  closing: ReadonlyMap<string, number>,
) => { choices: LegChoice[]; shown: readonly ShownSettlementLeg[] };

// The proposal is recomputed here from the stored fills, never taken from the client; `choose`
// supplies only each leg's outcome, price and costs and what the user was shown (ADR-0021 item 6).
async function settleOperation(
  user: { id: string },
  portfolio: PortfolioRef,
  operationId: string,
  basis: string,
  choose: ChooseSettlement,
): Promise<PortfolioActionResult> {
  const db = getDb();
  const repository = new PortfolioRepository(db, user, portfolio);
  const [fills, operations] = await Promise.all([
    repository.listFills(),
    repository.listOperations(),
  ]);
  const operation = operations.find((candidate) => candidate.id === operationId);
  if (!operation) {
    return { status: "error", error: "not_found" };
  }
  const operationFills = fills.filter((fill) => fill.operationId === operation.id);
  if (operation.status !== "open" || ledgerBasis(operation, operationFills) !== basis) {
    return { status: "error", error: "conflict" };
  }
  const [series, corporateActions] = await Promise.all([
    seriesByHolding(db, operationFills),
    corporateActionsByUnderlying(db, [operation.underlying]),
  ]);
  // The same inputs as `loadPortfolio`'s pending settlement: the two must agree.
  const at = nowInstant();
  const visible = factorsVisibleAt(corporateActions, at);
  const plan = planOperation(operationFills, series, visible, todaySaoPauloDate(new Date(at)));
  const expiry = plan.ok ? plan.state.expiry : null;
  if (!plan.ok || !expiry || plan.state.legs.length === 0) {
    return { status: "error", error: "no_proposal" };
  }
  const proposal = await proposeSettlementFor(
    db,
    operation.id,
    plan.state,
    expiry,
    operation.rolledFromOperationId,
  );
  if (!proposal || !(await hasExpired(db, expiry, nowInstant()))) {
    return { status: "error", error: "no_proposal" };
  }
  const closing = closingQuantities(
    proposal.legs,
    plan.state.corporateActionNormalizationSkipped
      ? {
          openedAt: plan.state.openedAt,
          expiry,
          factors: visible.get(operation.underlying) ?? [],
        }
      : null,
  );
  if (!closing) {
    return { status: "error", error: "no_proposal" };
  }
  const { choices, shown } = choose(proposal, closing);
  // #271, #282: refuse rather than settle against a quantity the dialog
  // showed before a corporate action was ingested between render and confirm. The dialog and
  // the ledger both read `closingQuantities`, so this compares what was shown with what would
  // be stored.
  const quantityMismatch = shown.some((leg) => {
    const expected = closing.get(leg.ticker);
    return expected !== undefined && expected !== leg.quantity;
  });
  // ADR-0062: the same guard as the quantity one above, for a cash-settled leg's own cash
  // flow, recomputed here from the freshly built proposal rather than taken from the client.
  const cashSettlementMismatch = shown.some((leg) => {
    const settlement = proposal.legs.find((candidate) => candidate.leg.ticker === leg.ticker);
    return settlement !== undefined && settlement.cashSettlementValue !== leg.cashSettlementValue;
  });
  if (quantityMismatch || cashSettlementMismatch) {
    return { status: "error", error: "conflict" };
  }
  const settlement = planSettlement(operation.underlying, expiry, closing, proposal.legs, choices);
  if (!settlement.ok) {
    return { status: "error", error: settlement.reason };
  }
  // A stock fill made after the expiry can be in the operation.
  const closedAt = operationFills.reduce(
    (latest, fill) => (fill.session > latest ? fill.session : latest),
    expiry,
  );
  const result = await repository.settle(operation.id, basis, settlement.fills, closedAt);
  return result.ok ? { status: "ok" } : { status: "error", error: result.reason };
}

const settleAllInputSchema = z.strictObject({ portfolioId: idSchema });

export type SettleAllResult =
  | { status: "ok"; settled: number; failed: number }
  | { status: "error"; error: "invalid_input" | "not_found" | "rate_limited" };

// "Confirmar tudo" (docs/adr/0085 "Settlement"): a paper portfolio's every pending settlement, each
// confirmed exactly as the engine proposed it. The real portfolio keeps one confirmation per
// operation.
export async function confirmAllSettlementsAction(input: unknown): Promise<SettleAllResult> {
  const parsed = settleAllInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid_input" };
  }
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email, "portfolio/write"))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const portfolio = await myWritablePortfolio(user, parsed.data.portfolioId);
    if (portfolio?.kind !== "paper") {
      return { status: "error" as const, error: "not_found" as const };
    }
    const model = await loadPortfolio(getDb(), user, portfolio, nowInstant());
    let settled = 0;
    let failed = 0;
    for (const pending of model.pendingSettlements) {
      const result = await settleOperation(
        user,
        portfolio,
        pending.operation.id,
        pending.basis,
        (proposal, closing) =>
          acceptProposal(proposal, closing, pending.strikes, paperSettlementCosts),
      );
      if (result.status === "ok") settled += 1;
      else failed += 1;
    }
    revalidatePortfolio();
    return { status: "ok" as const, settled, failed };
  });
}
