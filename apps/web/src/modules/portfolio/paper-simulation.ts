import { z } from "zod";
import type { ContemplatedLeg, DecimalString, SessionDate, Ticker } from "@fetha/contracts";
import type { LimitBreach } from "@fetha/engine";

import { getDb, type Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";

import { idSchema } from "./id-schema";
import {
  lastCloses,
  paperBookingSession,
  paperEntryWindow,
  pricePaperLegs,
  referenceCloseIsCurrent,
  type LastClose,
  type PaperLeg,
} from "./paper-entry";
import { parsePriceInput } from "./parse-price";
import { parseStartingCash, riskProfileFor } from "./portfolio-capital";
import {
  countLiveOpenOperations,
  recordParsedFillsAsOperation,
  type RecordFillsAsOperationResult,
} from "./portfolio-service";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";
import { RiskProfileRepository } from "./risk-profile-repository";
import { PORTFOLIO_NAME_MAX_LENGTH } from "./portfolio-name";

export const portfolioNameSchema = z.string().trim().min(1).max(PORTFOLIO_NAME_MAX_LENGTH);

export const MAX_PAPER_LEGS = 8;

// Where "Simular" writes (docs/adr/0085 "Simular"): a paper portfolio the user already has, or a
// new one created in the same transaction. Starting cash and leg prices arrive as the pt-BR
// strings the user typed; prices are keyed by ticker, one per leg.
const pricesSchema = z.record(z.string().min(1).max(32), z.string().max(32)).optional();

export const simulateTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("existing"), portfolioId: idSchema, prices: pricesSchema }),
  z.strictObject({
    kind: z.literal("new"),
    name: portfolioNameSchema,
    startingCash: z.string().max(32),
    prices: pricesSchema,
  }),
]);
export type SimulateTarget = z.input<typeof simulateTargetSchema>;

export interface SimulateLegQuote {
  ticker: Ticker;
  side: ContemplatedLeg["side"];
  quantity: number;
  lastClose: LastClose | null;
}

export type SimulateResult =
  | { status: "ok"; portfolioId: string; operationId: string; limitBreaches: LimitBreach[] }
  // docs/adr/0085 "Paper fills": today's session has opened, so the latest close no longer stands
  // for a price; the dialog asks for one per leg, the last close shown only as a hint.
  | { status: "error"; error: "prices_required"; legs: SimulateLegQuote[] }
  | {
      status: "error";
      error:
        | "invalid_input"
        | "not_found"
        | "cap_reached"
        | "no_session"
        | "unpriced"
        | "rate_limited"
        | Exclude<RecordFillsAsOperationResult, { ok: true }>["reason"];
    };

export interface SimulatedLegs {
  underlying: Ticker;
  legs: readonly ContemplatedLeg[];
}

// Shared with the backdated simulation (docs/adr/0091), under the same limiter key.
export const PAPER_SIMULATE_RATE_LIMIT = { windowSeconds: 60, max: 20 };

// Thrown, never returned, inside the transaction so a refusal after the new portfolio's insert
// rolls it back (the same reason as `ExecutePlanRefusedError`, ADR-0079).
type RefusalReason = "cap_reached" | Exclude<RecordFillsAsOperationResult, { ok: true }>["reason"];

class SimulateRefusedError extends Error {
  constructor(public readonly reason: RefusalReason) {
    super(`simulate refused: ${reason}`);
  }
}

type ParsedPrices = Map<string, DecimalString> | null;

function parsePrices(raw: Record<string, string> | undefined): ParsedPrices | undefined {
  if (!raw) return null;
  const prices = new Map<string, DecimalString>();
  for (const [ticker, value] of Object.entries(raw)) {
    if (value.trim() === "") continue;
    const price = parsePriceInput(value);
    if (price === null) return undefined;
    prices.set(ticker, price);
  }
  return prices;
}

// "Simular" (docs/adr/0085 "Simular"): the legs a caller read from its own stored row (a plan, a
// suggestion), each as a paper fill, grouped into one operation of a paper portfolio this user
// owns. While the latest close is current, a leg without a price of its own fills at the reference
// close if its series traded at that close; otherwise, and once today's session has opened, every
// leg needs the user's price. The risk profile's limits, read against the target's own starting
// cash, are checked as advice and returned, never enforced. The legs loader runs with the session
// user, so a caller can only ever read its own or shared rows.
export async function simulateIntoPaper(
  rawTarget: unknown,
  loadLegs: (db: Database, user: ScopedUser) => Promise<SimulatedLegs | null>,
): Promise<SimulateResult> {
  const parsedTarget = simulateTargetSchema.safeParse(rawTarget);
  if (!parsedTarget.success) return { status: "error", error: "invalid_input" };
  const target = parsedTarget.data;
  const startingCash = target.kind === "new" ? parseStartingCash(target.startingCash) : null;
  const givenPrices = parsePrices(target.prices);
  if ((target.kind === "new" && startingCash === null) || givenPrices === undefined) {
    return { status: "error", error: "invalid_input" };
  }

  return withAuthenticatedAction(async (): Promise<SimulateResult> => {
    const user = await requireUser();
    const db = getDb();
    try {
      await enforceAccountRateLimit(
        db,
        user.email,
        "portfolio/simulate",
        PAPER_SIMULATE_RATE_LIMIT,
      );
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error", error: "rate_limited" };
      }
      throw error;
    }
    const portfolios = new PortfoliosRepository(db, user);
    let existing: PortfolioRef | null = null;
    if (target.kind === "existing") {
      existing = await portfolios.resolveWritable(target.portfolioId);
      if (existing?.kind !== "paper") return { status: "error", error: "not_found" };
    }

    const loaded = await loadLegs(db, user);
    if (!loaded || loaded.legs.length === 0 || loaded.legs.length > MAX_PAPER_LEGS) {
      return { status: "error", error: "not_found" };
    }
    const window = await paperEntryWindow(db);
    if (!window) return { status: "error", error: "no_session" };
    const closed = window.latestClosed;
    const legs: PaperLeg[] = loaded.legs.map((leg) => {
      const price = givenPrices?.get(leg.ticker);
      return {
        role: leg.role,
        side: leg.side,
        ticker: leg.ticker,
        quantity: leg.quantity,
        ...(price ? { price } : {}),
      };
    });
    const pricesRequired = async (): Promise<SimulateResult> => {
      const hints = await lastCloses(db, loaded.underlying, legs, closed.close, closed.date);
      return {
        status: "error",
        error: "prices_required",
        legs: legs.map((leg, index) => ({
          ticker: leg.ticker,
          side: leg.side,
          quantity: leg.quantity,
          lastClose: hints[index] ?? null,
        })),
      };
    };
    if (!referenceCloseIsCurrent(window) && legs.some((leg) => !leg.price)) {
      return pricesRequired();
    }

    const profile = await new RiskProfileRepository(db, user).current();
    const capital = existing ?? { kind: "paper" as const, startingCashCentavos: startingCash };
    const priced = await pricePaperLegs(db, loaded.underlying, legs, closed.close, {
      riskProfile: riskProfileFor(capital, profile),
      openOperationCount: existing
        ? await countLiveOpenOperations(db, user, existing, closed.close)
        : 0,
    });
    if (!priced.ok) {
      // A leg whose series did not trade at the latest close has no reference to default to:
      // the dialog asks for every leg's price, as it does once today's session has opened.
      return priced.reason === "price_required"
        ? pricesRequired()
        : { status: "error", error: "unpriced" };
    }
    const session: SessionDate = paperBookingSession(window);

    try {
      return await db.transaction(async (tx) => {
        let portfolio = existing;
        if (!portfolio) {
          const created = await portfolios.createPaper(
            {
              name: target.kind === "new" ? target.name : "",
              startingCashCentavos: startingCash ?? 0,
            },
            tx,
          );
          if (!created.ok) throw new SimulateRefusedError(created.reason);
          portfolio = created.portfolio;
        }
        const recorded = await recordParsedFillsAsOperation(
          db,
          tx,
          user,
          portfolio,
          session,
          priced.prices,
        );
        if (!recorded.ok) throw new SimulateRefusedError(recorded.reason);
        return {
          status: "ok" as const,
          portfolioId: portfolio.id,
          operationId: recorded.operationId,
          limitBreaches: priced.limitBreaches,
        };
      });
    } catch (error) {
      if (error instanceof SimulateRefusedError) {
        return { status: "error", error: error.reason };
      }
      throw error;
    }
  });
}
