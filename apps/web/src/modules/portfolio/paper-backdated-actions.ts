"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  decimalStringSchema,
  optionRightSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
  type ContemplatedLeg,
  type DecimalString,
  type Quantity,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import { engine, type LegValuation, type MarketView, type TradingSession } from "@fetha/engine";

import { getDb, type Database } from "@/db/client";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";
import {
  buildOperationMarketView,
  firstTradingSession,
  latestCandle,
  optionSeriesForFills,
  seriesKey,
  tradingSessionForDate,
} from "@/modules/market-data";

import { factorsVisibleAt, rollHoldings } from "./corporate-action-basis";
import { idSchema } from "./id-schema";
import { paperBookingSession, paperEntryWindow } from "./paper-entry";
import { paperFillAt } from "./paper-costs";
import { MAX_PAPER_LEGS, PAPER_SIMULATE_RATE_LIMIT, portfolioNameSchema } from "./paper-simulation";
import { parseStartingCash } from "./portfolio-capital";
import {
  corporateActionsByUnderlying,
  recordBackdatedFillsAsOperation,
  type BackdatedFillInput,
  type RecordFillsAsOperationResult,
} from "./portfolio-service";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";
import { fillSides, type AssetClass, type FillSide } from "./schema";

const backdatedInputSchema = z.strictObject({
  legs: z
    .array(
      z.strictObject({
        ticker: tickerSchema,
        side: z.enum(fillSides),
        quantity: quantitySchema,
      }),
    )
    .min(1)
    .max(MAX_PAPER_LEGS),
  entrySession: sessionDateSchema,
  exitSession: sessionDateSchema.nullish(),
  // "Simular"'s targets (docs/adr/0085) without prices: a backdated fill is always priced from
  // the reference data (docs/adr/0092).
  target: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("existing"), portfolioId: idSchema }),
    z.strictObject({
      kind: z.literal("new"),
      name: portfolioNameSchema,
      startingCash: z.string().max(32),
    }),
  ]),
});

export type SimulateBackdatedInput = z.input<typeof backdatedInputSchema>;

// docs/adr/0092: the option's own close that session, or the engine's fair value when it did not
// trade, shown with a note.
export type BackdatedPriceSource = "close" | "fair_value";

export interface BackdatedLegPrice {
  price: DecimalString;
  priceSource: BackdatedPriceSource;
}

export interface BackdatedLegResult {
  ticker: Ticker;
  entry: BackdatedLegPrice;
  exit: BackdatedLegPrice | null;
}

type RecordRefusal = Exclude<RecordFillsAsOperationResult, { ok: true }>["reason"];

export type SimulateBackdatedResult =
  | { status: "ok"; portfolioId: string; operationId: string; legs: BackdatedLegResult[] }
  | {
      status: "error";
      error:
        | "invalid_input"
        | "not_found"
        | "cap_reached"
        | "rate_limited"
        | "no_session"
        | "before_history"
        | "not_in_past"
        | "exit_not_after_entry"
        | "exit_after_expiry"
        | "fractional_exit"
        | "unpriced"
        | RecordRefusal;
    };

type ErrorOf = Extract<SimulateBackdatedResult, { status: "error" }>["error"];

class BackdatedRefusedError extends Error {
  constructor(public readonly reason: "cap_reached" | RecordRefusal) {
    super(`backdated simulation refused: ${reason}`);
  }
}

interface BackdatedLeg {
  ticker: Ticker;
  side: FillSide;
  quantity: Quantity;
  role: ContemplatedLeg["role"];
  assetClass: AssetClass;
}

interface Instruments {
  underlying: Ticker;
  legs: BackdatedLeg[];
  expiry: SessionDate | null;
}

const refused = (error: ErrorOf): SimulateBackdatedResult => ({ status: "error", error });

async function resolveInstruments(
  db: Database,
  legs: readonly { ticker: Ticker; side: FillSide; quantity: Quantity }[],
  session: SessionDate,
): Promise<Instruments | ErrorOf> {
  const series = await optionSeriesForFills(
    db,
    legs.map((leg) => ({ ticker: leg.ticker, session })),
  );
  const underlyings = new Set<Ticker>();
  const expiries = new Set<SessionDate>();
  const resolved: BackdatedLeg[] = [];
  for (const leg of legs) {
    const listed = series.get(seriesKey(leg.ticker, session));
    if (listed) {
      expiries.add(sessionDateSchema.parse(listed.expiry));
      underlyings.add(tickerSchema.parse(listed.underlying));
      resolved.push({ ...leg, role: optionRightSchema.parse(listed.right), assetClass: "option" });
    } else if (await latestCandle(db, leg.ticker)) {
      underlyings.add(leg.ticker);
      resolved.push({ ...leg, role: "stock", assetClass: "stock" });
    } else {
      return "unknown_instrument";
    }
  }
  const [underlying] = underlyings;
  if (!underlying || underlyings.size > 1) return "mixed_underlyings";
  if (expiries.size > 1) return "mixed_expiries";
  const [expiry] = expiries;
  return { underlying, legs: resolved, expiry: expiry ?? null };
}

function tradedAtClose(view: MarketView, ticker: string, session: SessionDate): boolean {
  return view.optionPrices.some(
    (row) =>
      row.ticker === ticker && row.session === session && row.trades > 0 && row.close !== null,
  );
}

// docs/adr/0092 "The user never types a price": a stock at that exact session's candle close; an
// option at that session's close when it traded under the epoch the engine resolves there
// (`buildOperationMarketView` keeps only that epoch's prices), else at the engine's fair value.
function referenceFor(
  leg: BackdatedLeg,
  valuation: LegValuation | undefined,
  view: MarketView,
  session: SessionDate,
): BackdatedLegPrice | null {
  if (!valuation) return null;
  const fresh = valuation.price !== null && valuation.stale === null;
  if (leg.assetClass === "stock") {
    return fresh && valuation.price ? { price: valuation.price, priceSource: "close" } : null;
  }
  if (
    fresh &&
    valuation.price &&
    valuation.priceSource === "close" &&
    tradedAtClose(view, leg.ticker, session)
  ) {
    return { price: valuation.price, priceSource: "close" };
  }
  return valuation.fairValue ? { price: valuation.fairValue, priceSource: "fair_value" } : null;
}

interface PricedSession {
  fills: BackdatedFillInput[];
  prices: (BackdatedLegPrice & { ticker: Ticker })[];
}

async function priceAtSession(
  db: Database,
  instruments: Instruments,
  session: TradingSession,
  sideOf: (leg: BackdatedLeg) => FillSide,
): Promise<PricedSession | null> {
  const view = await buildOperationMarketView(db, instruments.underlying, session.close);
  const pricing = await engine.priceOperation({
    view,
    at: session.close,
    legs: instruments.legs.map((leg) => ({
      role: leg.role,
      side: sideOf(leg),
      ticker: leg.ticker,
      quantity: leg.quantity,
    })),
  });
  if (!pricing.ok) return null;
  const priced: PricedSession = { fills: [], prices: [] };
  for (const [index, leg] of instruments.legs.entries()) {
    const reference = referenceFor(leg, pricing.value.legs[index], view, session.date);
    if (!reference) return null;
    const side = sideOf(leg);
    const filled = paperFillAt(leg.assetClass, side, reference.price, leg.quantity, true);
    priced.fills.push({
      session: session.date,
      fill: {
        ticker: leg.ticker,
        side,
        quantity: leg.quantity,
        price: filled.price,
        costsCentavos: filled.costs,
      },
    });
    priced.prices.push({
      ticker: leg.ticker,
      price: filled.price,
      priceSource: reference.priceSource,
    });
  }
  return priced;
}

const opposite = (side: FillSide): FillSide => (side === "buy" ? "sell" : "buy");

// The exit closes what the entry became by `exit`: each leg rolled from the entry across the
// events visible at the exit's close, as the portfolio reads it (`rollHoldings`). Null when an
// event cannot be applied or leaves nothing of a leg.
async function exitLegs(
  db: Database,
  instruments: Instruments,
  entry: SessionDate,
  exit: TradingSession,
): Promise<BackdatedLeg[] | null> {
  const factors =
    factorsVisibleAt(
      await corporateActionsByUnderlying(db, [instruments.underlying]),
      exit.close,
    ).get(instruments.underlying) ?? [];
  const legs: BackdatedLeg[] = [];
  for (const [seq, leg] of instruments.legs.entries()) {
    const bought = {
      ...leg,
      side: "buy" as const,
      price: decimalStringSchema.parse("0"),
      session: entry,
      seq,
      expiry: leg.assetClass === "option" ? instruments.expiry : null,
      costsCentavos: 0,
    };
    const { holdings, refused } = rollHoldings([bought], exit.date, () => factors);
    const [holding] = holdings;
    if (refused.size > 0 || !holding) return null;
    legs.push({ ...leg, quantity: quantitySchema.parse(holding.position.quantity) });
  }
  return legs;
}

// docs/adr/0092 "Backdated fills": a paper trade entered at a past session's reference close and,
// when an exit session is given, closed at that session's, written as one operation of
// `paper_backdated` fills into a paper portfolio this user owns. Every ADR-0085 rule a paper fill
// obeys applies; a new portfolio is created in the same transaction and rolled back on refusal.
export async function simulateBackdatedAction(raw: unknown): Promise<SimulateBackdatedResult> {
  const parsed = backdatedInputSchema.safeParse(raw);
  if (!parsed.success) return refused("invalid_input");
  const { legs, entrySession, exitSession, target } = parsed.data;
  const startingCash = target.kind === "new" ? parseStartingCash(target.startingCash) : null;
  if (target.kind === "new" && startingCash === null) return refused("invalid_input");

  const result = await withAuthenticatedAction(async (): Promise<SimulateBackdatedResult> => {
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
      if (error instanceof AccountRateLimitExceededError) return refused("rate_limited");
      throw error;
    }
    const portfolios = new PortfoliosRepository(db, user);
    let existing: PortfolioRef | null = null;
    if (target.kind === "existing") {
      existing = await portfolios.resolveWritable(target.portfolioId);
      if (existing?.kind !== "paper") return refused("not_found");
    }

    const [floor, window] = await Promise.all([firstTradingSession(db), paperEntryWindow(db)]);
    if (!floor || !window) return refused("no_session");
    const booking = paperBookingSession(window);
    if (entrySession < floor.date) return refused("before_history");
    const entry = await tradingSessionForDate(db, entrySession);
    if (!entry) return refused("not_a_session");
    if (entrySession >= booking) return refused("not_in_past");
    const exit = exitSession ? await tradingSessionForDate(db, exitSession) : null;
    if (exitSession) {
      if (!exit) return refused("not_a_session");
      if (exitSession <= entrySession) return refused("exit_not_after_entry");
      if (exitSession >= booking) return refused("not_in_past");
    }

    const instruments = await resolveInstruments(db, legs, entrySession);
    if (typeof instruments === "string") return refused(instruments);
    if (exitSession && instruments.expiry && exitSession > instruments.expiry) {
      return refused("exit_after_expiry");
    }
    const closing = exit ? await exitLegs(db, instruments, entrySession, exit) : null;
    if (exit && !closing) return refused("fractional_exit");

    const entryPriced = await priceAtSession(db, instruments, entry, (leg) => leg.side);
    const exitPriced =
      exit && closing
        ? await priceAtSession(db, { ...instruments, legs: closing }, exit, (leg) =>
            opposite(leg.side),
          )
        : null;
    if (!entryPriced || (exit && !exitPriced)) return refused("unpriced");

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
          if (!created.ok) throw new BackdatedRefusedError(created.reason);
          portfolio = created.portfolio;
        }
        const recorded = await recordBackdatedFillsAsOperation(db, tx, user, portfolio, [
          ...entryPriced.fills,
          ...(exitPriced?.fills ?? []),
        ]);
        if (!recorded.ok) throw new BackdatedRefusedError(recorded.reason);
        return {
          status: "ok" as const,
          portfolioId: portfolio.id,
          operationId: recorded.operationId,
          legs: entryPriced.prices.map(({ ticker, ...entryPrice }, index) => {
            const exitPrice = exitPriced?.prices[index];
            return {
              ticker,
              entry: entryPrice,
              exit: exitPrice
                ? { price: exitPrice.price, priceSource: exitPrice.priceSource }
                : null,
            };
          }),
        };
      });
    } catch (error) {
      if (error instanceof BackdatedRefusedError) return refused(error.reason);
      throw error;
    }
  });
  if (result.status === "ok") revalidatePath("/carteira");
  return result;
}
