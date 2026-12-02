import { z } from "zod";
import type { ContemplatedLeg, Ticker } from "@fetha/contracts";

import { getDb, type Database } from "@/db/client";
import { parseCentavosInput } from "@/lib/format/parse-money";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";

import { paperEntryWindow, paperLegPrices } from "./paper-entry";
import {
  recordParsedFillsAsOperation,
  type RecordFillsAsOperationResult,
} from "./portfolio-service";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";
import { PORTFOLIO_NAME_MAX_LENGTH } from "./schema";

export const portfolioNameSchema = z.string().trim().min(1).max(PORTFOLIO_NAME_MAX_LENGTH);

// Where "Simular" writes (docs/adr/0083 item 9): a paper portfolio the user already has, or a new
// one created in the same transaction. Starting cash arrives as the pt-BR string the user typed.
export const simulateTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("existing"), portfolioId: z.string().min(1).max(64) }),
  z.strictObject({
    kind: z.literal("new"),
    name: portfolioNameSchema,
    startingCash: z.string().max(32),
  }),
]);
export type SimulateTarget = z.input<typeof simulateTargetSchema>;

export type SimulateResult =
  | { status: "ok"; portfolioId: string; operationId: string }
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

const SIMULATE_RATE_LIMIT = { windowSeconds: 60, max: 20 };

// Thrown, never returned, inside the transaction so a refusal after the new portfolio's insert
// rolls it back (the same reason as `ExecutePlanRefusedError`, ADR-0079).
class SimulateRefusedError extends Error {
  constructor(public readonly reason: Extract<SimulateResult, { status: "error" }>["error"]) {
    super(`simulate refused: ${reason}`);
  }
}

// "Simular" (docs/adr/0083 item 9): the legs a caller read from its own stored row (a plan, a
// suggestion), each as a paper fill at the reference close of the latest closed session with the
// cost model's costs, grouped into one operation of a paper portfolio this user owns. The legs
// loader runs with the session user, so a caller can only ever read its own or shared rows.
export async function simulateIntoPaper(
  rawTarget: unknown,
  loadLegs: (db: Database, user: ScopedUser) => Promise<SimulatedLegs | null>,
): Promise<SimulateResult> {
  const parsedTarget = simulateTargetSchema.safeParse(rawTarget);
  if (!parsedTarget.success) return { status: "error", error: "invalid_input" };
  const target = parsedTarget.data;
  const startingCash = target.kind === "new" ? parseCentavosInput(target.startingCash) : null;
  if (target.kind === "new" && (startingCash === null || startingCash <= 0)) {
    return { status: "error", error: "invalid_input" };
  }

  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    const db = getDb();
    try {
      await enforceAccountRateLimit(db, user.email, "portfolio/simulate", SIMULATE_RATE_LIMIT);
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error" as const, error: "rate_limited" as const };
      }
      throw error;
    }
    const portfolios = new PortfoliosRepository(db, user);
    let existing: PortfolioRef | null = null;
    if (target.kind === "existing") {
      existing = await portfolios.resolve(target.portfolioId);
      if (!existing || existing.kind !== "paper" || existing.archivedAt) {
        return { status: "error" as const, error: "not_found" as const };
      }
    }

    const loaded = await loadLegs(db, user);
    if (!loaded || loaded.legs.length === 0) {
      return { status: "error" as const, error: "not_found" as const };
    }
    const window = await paperEntryWindow(db);
    if (!window) return { status: "error" as const, error: "no_session" as const };
    const prices = await paperLegPrices(
      db,
      loaded.underlying,
      loaded.legs,
      window.latestClosed.close,
    );
    if (!prices) return { status: "error" as const, error: "unpriced" as const };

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
          window.latestClosed.date,
          prices,
        );
        if (!recorded.ok) throw new SimulateRefusedError(recorded.reason);
        return {
          status: "ok" as const,
          portfolioId: portfolio.id,
          operationId: recorded.operationId,
        };
      });
    } catch (error) {
      if (error instanceof SimulateRefusedError) {
        return { status: "error" as const, error: error.reason };
      }
      throw error;
    }
  });
}
