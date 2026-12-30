"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
  type DecimalString,
  type RebalanceTarget,
  type SessionDate,
  type StoredRebalanceProposal,
} from "@fetha/contracts";

import { getDb, type Database } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { integerInputSchema, refusesQuantity } from "@/lib/format/parse-integer";
import { parseCentavosInput } from "@/lib/format/parse-money";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";
import { recordAccess } from "@/modules/audit";
import { isMarketIndex, latestCandle } from "@/modules/market-data";

import { idSchema } from "../id-schema";
import {
  lastCloses,
  paperBookingSession,
  paperEntryWindow,
  pricePaperLegs,
  referenceCloseIsCurrent,
  type LastClose,
} from "../paper-entry";
import { portfolioNameSchema } from "../paper-simulation";
import { parsePriceInput } from "../parse-price";
import { parseStartingCash } from "../portfolio-capital";
import { recordStandaloneFills, type RecordStandaloneFillsResult } from "../portfolio-service";
import type { RecordReview, RepeatRefusal } from "../recorded-repeats";
import { NO_ANSWERS, repeatAnswersSchema, type RepeatAnswers } from "../repeat-answers";
import { isBlankAmount, type ResolveFillInstrumentInput } from "../fill-validation";
import { PortfoliosRepository, type PortfolioRef } from "../portfolios-repository";
import { equalWeightTarget } from "./equal-weights";
import { RebalanceProposalsRepository } from "./proposals-repository";
import { ledgerBalances, proposeForPortfolio } from "./propose";
import { outrunsLedger } from "./stale";
import { RebalanceTargetsRepository } from "./targets-repository";
import { targetFormSchema, targetFromForm } from "./target-form";

const TARGET_RATE_LIMIT = { windowSeconds: 60, max: 30 };
const PREVIEW_RATE_LIMIT = { windowSeconds: 60, max: 20 };
const RESOLVE_RATE_LIMIT = { windowSeconds: 60, max: 20 };
const MAX_TRADES = 200;
const MAX_FILL_QUANTITY = 1_000_000;
const DEFAULT_RANKING_COUNT = 20;
const MAX_RANKING_COUNT = 50;

async function rateLimited(
  db: Database,
  email: string,
  path: string,
  rule: { windowSeconds: number; max: number },
): Promise<boolean> {
  try {
    await enforceAccountRateLimit(db, email, path, rule);
    return false;
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) return true;
    throw error;
  }
}

// docs/adr/0093 Consequences: a target's ticker passes the same "does it exist" check a manual
// fill does.
async function unknownTicker(db: Database, target: RebalanceTarget): Promise<string | null> {
  for (const asset of target.assets) {
    if (isMarketIndex(asset.ticker) || !(await latestCandle(db, asset.ticker))) {
      return asset.ticker;
    }
  }
  return null;
}

// docs/adr/0093 "Stale proposals": a proposal computed against the old target is no longer the
// one to act on. Superseding the period's calendar proposal reopens the period ("When a proposal
// is due"), so the next night proposes against the edited target.
async function replaceTarget(
  db: Database,
  user: ScopedUser,
  portfolio: PortfolioRef,
  target: RebalanceTarget,
): Promise<void> {
  await db.transaction(async (tx) => {
    const targets = new RebalanceTargetsRepository(db, user);
    const proposals = new RebalanceProposalsRepository(db, user);
    await targets.save(portfolio, target, tx);
    if ((await proposals.supersedeOpen(portfolio, { trigger: "calendar" }, tx)) > 0) {
      await targets.resetCalendarCheck(portfolio, tx);
    }
    await proposals.supersedeOpen(portfolio, {}, tx);
  });
}

export type SaveTargetResult =
  | { status: "ok" }
  | {
      status: "error";
      error: "invalid_input" | "not_found" | "rate_limited";
    }
  | { status: "error"; error: "unknown_ticker"; ticker: string };

const saveTargetInputSchema = z.strictObject({ portfolioId: idSchema, form: targetFormSchema });

export async function saveRebalanceTargetAction(input: unknown): Promise<SaveTargetResult> {
  const parsed = saveTargetInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };
  const target = targetFromForm(parsed.data.form);
  if (!target) return { status: "error", error: "invalid_input" };

  return withAuthenticatedAction(async (): Promise<SaveTargetResult> => {
    const user = await requireUser();
    const db = getDb();
    if (await rateLimited(db, user.email, "portfolio/rebalance-target", TARGET_RATE_LIMIT)) {
      return { status: "error", error: "rate_limited" };
    }
    const portfolio = await new PortfoliosRepository(db, user).resolveWritable(
      parsed.data.portfolioId,
    );
    if (!portfolio) return { status: "error", error: "not_found" };
    const unknown = await unknownTicker(db, target);
    if (unknown) return { status: "error", error: "unknown_ticker", ticker: unknown };
    await replaceTarget(db, user, portfolio, target);
    revalidatePath("/carteira");
    revalidatePath("/sinais");
    return { status: "ok" };
  });
}

export type RemoveTargetResult = { status: "ok" } | { status: "error"; error: "not_found" };

export async function removeRebalanceTargetAction(input: unknown): Promise<RemoveTargetResult> {
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "not_found" };
  return withAuthenticatedAction(async (): Promise<RemoveTargetResult> => {
    const user = await requireUser();
    const db = getDb();
    const portfolio = await new PortfoliosRepository(db, user).resolveWritable(parsed.data);
    if (!portfolio) return { status: "error", error: "not_found" };
    const removed = await db.transaction(async (tx) => {
      await new RebalanceProposalsRepository(db, user).supersedeOpen(portfolio, {}, tx);
      return new RebalanceTargetsRepository(db, user).remove(portfolio, tx);
    });
    revalidatePath("/carteira");
    revalidatePath("/sinais");
    return removed ? { status: "ok" } : { status: "error", error: "not_found" };
  });
}

export type PreviewRebalanceResult =
  | {
      status: "ok";
      session: SessionDate;
      proposal: StoredRebalanceProposal;
      shareTickers: string[];
    }
  | {
      status: "error";
      error:
        "invalid_input" | "not_found" | "no_session" | "unpriced" | "unavailable" | "rate_limited";
    };

const previewInputSchema = z.strictObject({
  portfolioId: idSchema,
  contribution: z.string().max(32),
});

// "Calcular agora" (docs/adr/0093): at the latest closed session, every published drift
// rebalanced (band "0"), the contribution added to cash. Computed and returned, never stored; it
// reads holdings, so it is logged as a portfolio read ("LGPD").
export async function previewRebalanceAction(input: unknown): Promise<PreviewRebalanceResult> {
  const parsed = previewInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };
  const contribution =
    parsed.data.contribution.trim() === "" ? 0 : parseCentavosInput(parsed.data.contribution);
  if (contribution === null || contribution > 1_000_000_000_00) {
    return { status: "error", error: "invalid_input" };
  }

  return withAuthenticatedAction(async (): Promise<PreviewRebalanceResult> => {
    const user = await requireUser();
    const db = getDb();
    if (await rateLimited(db, user.email, "portfolio/rebalance-preview", PREVIEW_RATE_LIMIT)) {
      return { status: "error", error: "rate_limited" };
    }
    const portfolio = await new PortfoliosRepository(db, user).resolve(parsed.data.portfolioId);
    if (!portfolio) return { status: "error", error: "not_found" };
    await recordAccess("portfolio_read");
    const target = await new RebalanceTargetsRepository(db, user).forPortfolio(portfolio);
    if (!target) return { status: "error", error: "not_found" };
    const window = await paperEntryWindow(db);
    if (!window) return { status: "error", error: "no_session" };
    const result = await proposeForPortfolio(db, user, portfolio, target, {
      at: window.latestClosed.close,
      band: "0",
      contribution,
    });
    if (!result.ok) return { status: "error", error: result.reason };
    return {
      status: "ok",
      session: window.latestClosed.date,
      proposal: result.proposal,
      shareTickers: [...result.shareTickers],
    };
  });
}

type FillRefusal = Exclude<Exclude<RecordStandaloneFillsResult, { ok: true }>["reason"], "review">;

export interface ApplyPriceRequest {
  ticker: string;
  lastClose: LastClose | null;
}

export type ResolveProposalResult =
  | { status: "ok"; portfolioId: string }
  | ({ status: "review" } & RecordReview)
  | { status: "error"; error: "prices_required"; tickers: ApplyPriceRequest[] }
  | {
      status: "error";
      error:
        | "invalid_input"
        | "invalid_quantity"
        | "not_found"
        | "rate_limited"
        | "no_session"
        | "unpriced"
        | "stale"
        | "costs_required"
        | FillRefusal;
    };

type Refusal = { ok: false; reason: "not_found" | "stale" | FillRefusal } | RepeatRefusal;

class ResolveRefusedError extends Error {
  constructor(public readonly refusal: Refusal) {
    super(`rebalance proposal refused: ${refusal.reason}`);
  }
}

async function resolveWithFills(
  db: Database,
  user: ScopedUser,
  proposalId: string,
  resolution:
    { status: "applied"; proposed: StoredRebalanceProposal["trades"] } | { status: "executed" },
  write: {
    portfolio: PortfolioRef;
    session: SessionDate;
    fills: ResolveFillInstrumentInput[];
    answers?: RepeatAnswers;
  },
): Promise<ResolveProposalResult> {
  const proposals = new RebalanceProposalsRepository(db, user);
  try {
    await db.transaction(async (tx) => {
      if (resolution.status === "applied") {
        const balances = await ledgerBalances(db, user, write.portfolio, nowInstant());
        if (outrunsLedger({ trades: resolution.proposed, ...balances })) {
          throw new ResolveRefusedError({ ok: false, reason: "stale" });
        }
      }
      const recorded = await recordStandaloneFills(
        db,
        tx,
        user,
        write.portfolio,
        write.session,
        write.fills,
        write.answers ?? NO_ANSWERS,
      );
      if (!recorded.ok) {
        throw new ResolveRefusedError(recorded);
      }
      if (!(await proposals.resolve(proposalId, resolution.status, tx))) {
        throw new ResolveRefusedError({ ok: false, reason: "not_found" });
      }
    });
  } catch (error) {
    if (!(error instanceof ResolveRefusedError)) throw error;
    const { refusal } = error;
    if (refusal.reason !== "review") return { status: "error", error: refusal.reason };
    await recordAccess("portfolio_read");
    return { status: "review", ...refusal.review };
  }
  revalidatePath("/sinais");
  revalidatePath("/carteira");
  return { status: "ok", portfolioId: write.portfolio.id };
}

const pricesSchema = z
  .record(tickerSchema, z.string().max(32))
  .refine((prices) => Object.keys(prices).length <= MAX_TRADES);
const applyInputSchema = z.strictObject({ proposalId: idSchema, prices: pricesSchema.optional() });

// "Aplicar" (docs/adr/0093): the trades as paper fills, priced like every paper fill (ADR-0085):
// the reference close while it is current, otherwise one price per ticker typed by the user.
export async function applyRebalanceProposalAction(input: unknown): Promise<ResolveProposalResult> {
  const parsed = applyInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };

  return withAuthenticatedAction(async (): Promise<ResolveProposalResult> => {
    const user = await requireUser();
    const typed = new Map<string, DecimalString>();
    for (const [ticker, raw] of Object.entries(parsed.data.prices ?? {})) {
      if (raw.trim() === "") continue;
      const price = parsePriceInput(raw);
      if (price === null) return { status: "error", error: "invalid_input" };
      typed.set(ticker, price);
    }
    const db = getDb();
    if (await rateLimited(db, user.email, "portfolio/rebalance-resolve", RESOLVE_RATE_LIMIT)) {
      return { status: "error", error: "rate_limited" };
    }
    const record = await new RebalanceProposalsRepository(db, user).findOpen(
      parsed.data.proposalId,
    );
    if (record?.portfolioKind !== "paper") return { status: "error", error: "not_found" };
    const portfolio = await new PortfoliosRepository(db, user).resolveWritable(record.portfolioId);
    if (!portfolio) return { status: "error", error: "not_found" };
    const window = await paperEntryWindow(db);
    if (!window) return { status: "error", error: "no_session" };
    const closed = window.latestClosed;
    const trades = record.proposal.trades;
    const tickers = [...new Set(trades.map((trade) => trade.ticker))];

    const pricesRequired = async (): Promise<ResolveProposalResult> => ({
      status: "error",
      error: "prices_required",
      tickers: await Promise.all(
        tickers.map(async (ticker) => {
          const leg = {
            role: "stock" as const,
            side: "buy" as const,
            ticker,
            quantity: quantitySchema.parse(1),
          };
          const [hint] = await lastCloses(db, ticker, [leg], closed.close, closed.date);
          return { ticker, lastClose: hint ?? null };
        }),
      ),
    });
    if (!referenceCloseIsCurrent(window) && tickers.some((ticker) => !typed.has(ticker))) {
      return pricesRequired();
    }

    const fills: ResolveFillInstrumentInput[] = [];
    for (const trade of trades) {
      const price = typed.get(trade.ticker);
      const priced = await pricePaperLegs(
        db,
        trade.ticker,
        [
          {
            role: "stock",
            side: trade.side,
            ticker: trade.ticker,
            quantity: trade.quantity,
            ...(price ? { price } : {}),
          },
        ],
        closed.close,
      );
      if (!priced.ok) {
        return priced.reason === "price_required"
          ? pricesRequired()
          : { status: "error", error: "unpriced" };
      }
      fills.push(...priced.prices);
    }
    return resolveWithFills(
      db,
      user,
      record.id,
      { status: "applied", proposed: trades },
      {
        portfolio,
        session: paperBookingSession(window),
        fills,
      },
    );
  });
}

const executeFillSchema = z.strictObject({
  ticker: tickerSchema,
  side: z.enum(["buy", "sell"]),
  quantity: integerInputSchema.pipe(z.int().max(MAX_FILL_QUANTITY)),
  price: z.string().max(32),
  costs: z.string().max(32),
});

const executeInputSchema = z.strictObject({
  proposalId: idSchema,
  session: sessionDateSchema,
  fills: z.array(executeFillSchema).min(1).max(MAX_TRADES),
  repeats: repeatAnswersSchema.optional(),
});

// "Executei" (docs/adr/0093, the plan pattern of ADR-0079 #381): the fills the user actually got,
// recorded as real manual fills. A row at quantity 0 is a trade left out.
export async function executeRebalanceProposalAction(
  input: unknown,
): Promise<ResolveProposalResult> {
  const parsed = executeInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      error: refusesQuantity(parsed.error) ? "invalid_quantity" : "invalid_input",
    };
  }
  const fills: ResolveFillInstrumentInput[] = [];
  let costsMissing = false;
  for (const fill of parsed.data.fills) {
    if (fill.quantity === 0) continue;
    const price = parsePriceInput(fill.price);
    const blank = isBlankAmount(fill.costs);
    const costs = blank ? 0 : parseCentavosInput(fill.costs);
    if (price === null || costs === null) return { status: "error", error: "invalid_input" };
    costsMissing ||= blank;
    fills.push({
      ticker: fill.ticker,
      side: fill.side,
      quantity: fill.quantity,
      price,
      costsCentavos: costs,
    });
  }
  if (costsMissing) return { status: "error", error: "costs_required" };

  return withAuthenticatedAction(async (): Promise<ResolveProposalResult> => {
    const user = await requireUser();
    const db = getDb();
    if (await rateLimited(db, user.email, "portfolio/rebalance-resolve", RESOLVE_RATE_LIMIT)) {
      return { status: "error", error: "rate_limited" };
    }
    const record = await new RebalanceProposalsRepository(db, user).findOpen(
      parsed.data.proposalId,
    );
    if (record?.portfolioKind !== "real") return { status: "error", error: "not_found" };
    const portfolio = await new PortfoliosRepository(db, user).resolveWritable(record.portfolioId);
    if (!portfolio) return { status: "error", error: "not_found" };
    const proposed = new Set(
      record.proposal.trades.map((trade) => `${trade.ticker}|${trade.side}`),
    );
    if (fills.some((fill) => !proposed.has(`${fill.ticker}|${fill.side}`))) {
      return { status: "error", error: "invalid_input" };
    }
    return resolveWithFills(
      db,
      user,
      record.id,
      { status: "executed" },
      {
        portfolio,
        session: parsed.data.session,
        fills,
        answers: parsed.data.repeats ?? NO_ANSWERS,
      },
    );
  });
}

export type IgnoreProposalResult = { status: "ok" } | { status: "error"; error: "not_found" };

export async function ignoreRebalanceProposalAction(input: unknown): Promise<IgnoreProposalResult> {
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "not_found" };
  return withAuthenticatedAction(async (): Promise<IgnoreProposalResult> => {
    const user = await requireUser();
    const proposals = new RebalanceProposalsRepository(getDb(), user);
    const ignored = await proposals.resolve(parsed.data, "ignored");
    if (!ignored) return { status: "error", error: "not_found" };
    revalidatePath("/sinais");
    revalidatePath("/carteira");
    return { status: "ok" };
  });
}

export type CreateTargetFromRankingResult =
  | { status: "ok"; portfolioId: string }
  | {
      status: "error";
      error: "invalid_input" | "not_found" | "cap_reached" | "rate_limited";
    }
  | { status: "error"; error: "unknown_ticker"; ticker: string };

const fromRankingInputSchema = z.strictObject({
  tickers: z.array(tickerSchema).min(1).max(MAX_RANKING_COUNT),
  count: z.coerce.number().int().min(1).max(MAX_RANKING_COUNT).default(DEFAULT_RANKING_COUNT),
  destination: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("existing"), portfolioId: idSchema }),
    z.strictObject({
      kind: z.literal("new"),
      name: portfolioNameSchema,
      startingCash: z.string().max(32),
    }),
  ]),
});

class CreateTargetRefusedError extends Error {
  constructor(public readonly reason: "cap_reached") {
    super(`create target refused: ${reason}`);
  }
}

// "Criar carteira-alvo" on the Magic Formula ranking (docs/adr/0093, #409): equal weights over
// the top `count` tickers the ranking showed, on a portfolio the user picks or a new paper one.
export async function createTargetFromRankingAction(
  input: unknown,
): Promise<CreateTargetFromRankingResult> {
  const parsed = fromRankingInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };
  const { destination } = parsed.data;
  const tickers = [...new Set(parsed.data.tickers)].slice(0, parsed.data.count);
  const startingCash =
    destination.kind === "new" ? parseStartingCash(destination.startingCash) : null;
  if (destination.kind === "new" && startingCash === null) {
    return { status: "error", error: "invalid_input" };
  }
  const target = equalWeightTarget(tickers);

  return withAuthenticatedAction(async (): Promise<CreateTargetFromRankingResult> => {
    const user = await requireUser();
    const db = getDb();
    if (await rateLimited(db, user.email, "portfolio/rebalance-target", TARGET_RATE_LIMIT)) {
      return { status: "error", error: "rate_limited" };
    }
    const unknown = await unknownTicker(db, target);
    if (unknown) return { status: "error", error: "unknown_ticker", ticker: unknown };
    const portfolios = new PortfoliosRepository(db, user);
    const targets = new RebalanceTargetsRepository(db, user);
    if (destination.kind === "existing") {
      const portfolio = await portfolios.resolveWritable(destination.portfolioId);
      if (!portfolio) return { status: "error", error: "not_found" };
      await replaceTarget(db, user, portfolio, target);
      revalidatePath("/carteira");
      revalidatePath("/sinais");
      return { status: "ok", portfolioId: portfolio.id };
    }
    try {
      const portfolioId = await db.transaction(async (tx) => {
        const created = await portfolios.createPaper(
          { name: destination.name, startingCashCentavos: startingCash ?? 0 },
          tx,
        );
        if (!created.ok) throw new CreateTargetRefusedError(created.reason);
        await targets.save(created.portfolio, target, tx);
        return created.portfolio.id;
      });
      revalidatePath("/carteira");
      return { status: "ok", portfolioId };
    } catch (error) {
      if (error instanceof CreateTargetRefusedError)
        return { status: "error", error: error.reason };
      throw error;
    }
  });
}
