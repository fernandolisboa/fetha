import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { eq, like } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clockAfterCloseOf } from "@/db/test/backdated-market";
import { importedFill } from "@/db/test/imported-fill";
import { realLedger, realPortfolio } from "@/db/test/portfolio";
import type { CurrentUser } from "@/modules/auth";
import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";

import { getDb } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { upsertCorporateActionFactor } from "@/modules/market-data/repositories/corporate-action-repository";
import { ensureMonthlyPartition } from "@/modules/market-data/repositories/partitions";
import {
  candles,
  corporateActionFactors,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";

let currentUser: CurrentUser | null = null;

vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  return {
    ...actual,
    requireUser: (): Promise<CurrentUser> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(currentUser);
    },
    forCurrentUser: <T extends UserScopedRepository>(
      db: Database,
      Repository: new (db: Database, user: CurrentUser) => T,
    ): Promise<T> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(new Repository(db, currentUser));
    },
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

async function realId(): Promise<string> {
  if (!currentUser) throw new Error("test setup: no session");
  return (await realPortfolio(getDb(), currentUser)).id;
}

vi.mock("@/modules/audit", async () => {
  const actual = await vi.importActual<typeof import("@/modules/audit")>("@/modules/audit");
  return { ...actual, recordAccess: () => Promise.resolve() };
});

const { buildRollProposalAction, recordRollAction } = await import("./roll-actions");
const { recordFillAction, groupFillsAction, confirmSettlementAction } =
  await import("../portfolio-actions");
const { loadPortfolio } = await import("../portfolio-service");

function businessDays(startIso: string, count: number): string[] {
  const days: string[] = [];
  const cursor = new Date(`${startIso}T00:00:00.000Z`);
  while (days.length < count) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      days.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

// Widened from 3 hex characters (#383, existing bug on main from #388): a 3-character random
// suffix collided on `option_series_pkey` under CI's own repeated runs (4096 possible
// underlyings, never cleaned up below until this same fix). 7 is the most this can take:
// `cotahistStockRowSchema`'s own `tickerSchema` (`@fetha/contracts`) caps a ticker at 12
// characters, and the longest derived ticker below appends a 3-character suffix
// (`F30`/`G30`/`F32`) to `Z` + `label` (1 character, every call site) + this random part, so
// `1 + 1 + 7 + 3 = 12` is the ceiling, not the `text` column itself, which has no length limit.
function uniqueTicker(label: string): string {
  return `Z${label}${crypto.randomUUID().replace(/-/g, "").slice(0, 7).toUpperCase()}`;
}

const seededUnderlyings: string[] = [];

const SESSIONS = businessDays("2026-11-16", 45);
const OPENED_SESSION = SESSIONS[0] ?? "";
const ANCHOR_SESSION = SESSIONS[2] ?? "";
// A real trading session the fixture seeds but never gives a candle to: the user's own
// execution session has to differ from the pricing session (the latest ingested candle) for
// the regression this file's own tests guard (#382) to mean anything.
const EXECUTION_SESSION = SESSIONS[3] ?? "";
const CURRENT_EXPIRY = SESSIONS[24] ?? "";
const NEXT_EXPIRY = SESSIONS[44] ?? "";
// A real trading session earlier than every session `seedMarket` seeds, so recording a roll
// against it is refused for being earlier than the source operation's own last fill, never for
// being an unseeded date (#382).
const EARLY_SESSION = businessDays("2026-11-09", 1)[0] ?? "";

interface Market {
  underlying: string;
  currentTicker: string;
  nextTicker: string;
  closedTicker: string;
}

async function seedMarket(options: { skipCurrentPrice?: boolean } = {}): Promise<Market> {
  const db = getDb();
  const underlying = uniqueTicker("U");
  seededUnderlyings.push(underlying);
  const currentTicker = `${underlying}F30`;
  const nextTicker = `${underlying}G30`;
  const closedTicker = `${underlying}F32`;

  await db
    .insert(tradingSessions)
    .values(
      SESSIONS.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    )
    .onConflictDoNothing();

  for (const session of SESSIONS.slice(0, 3)) {
    await upsertDailyCandles(db, session, new Date(`${session}T20:00:00.000Z`), [
      cotahistStockRowSchema.parse({
        kind: "stock",
        session,
        ticker: underlying,
        open: "30.000000",
        high: "30.500000",
        low: "29.500000",
        average: "30.000000",
        close: "30.000000",
        trades: 100,
        tradedQuantity: 10000,
      }),
    ]);
  }

  await db.insert(optionSeries).values([
    {
      isin: `ISIN-${currentTicker}`,
      ticker: currentTicker,
      underlying,
      right: "call",
      strike: "30.00000000",
      expiry: CURRENT_EXPIRY,
      style: "european",
      asOf: new Date(`${OPENED_SESSION}T13:00:00.000Z`),
    },
    {
      isin: `ISIN-${nextTicker}`,
      ticker: nextTicker,
      underlying,
      right: "call",
      strike: "30.00000000",
      expiry: NEXT_EXPIRY,
      style: "european",
      asOf: new Date(`${OPENED_SESSION}T13:00:00.000Z`),
    },
    {
      isin: `ISIN-${closedTicker}`,
      ticker: closedTicker,
      underlying,
      right: "call",
      strike: "32.00000000",
      expiry: CURRENT_EXPIRY,
      style: "european",
      asOf: new Date(`${OPENED_SESSION}T13:00:00.000Z`),
    },
  ]);

  await ensureMonthlyPartition(db, "option_daily_prices", ANCHOR_SESSION);
  await db.insert(optionDailyPrices).values([
    ...(options.skipCurrentPrice
      ? []
      : [
          {
            ticker: currentTicker,
            session: ANCHOR_SESSION,
            asOf: new Date(`${ANCHOR_SESSION}T20:00:00.000Z`),
            right: "call" as const,
            strike: "30.00000000",
            expiry: CURRENT_EXPIRY,
            average: "1.500000",
            close: "1.500000",
            trades: 10,
            tradedQuantity: 1000,
          },
        ]),
    {
      ticker: nextTicker,
      session: ANCHOR_SESSION,
      asOf: new Date(`${ANCHOR_SESSION}T20:00:00.000Z`),
      right: "call",
      strike: "30.00000000",
      expiry: NEXT_EXPIRY,
      average: "1.000000",
      close: "1.000000",
      trades: 10,
      tradedQuantity: 1000,
    },
  ]);

  return { underlying, currentTicker, nextTicker, closedTicker };
}

const createdEmails: string[] = [];

// An operation past its expiry on the real clock is no longer held, so these fixed sessions would
// stop rolling once CURRENT_EXPIRY goes by.
beforeEach(() => {
  clockAfterCloseOf(EXECUTION_SESSION);
});

afterEach(async () => {
  vi.useRealTimers();
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  // Deletes every option series, daily price and candle this run's own `seedMarket` calls
  // seeded, keyed by the same `uniqueTicker`-derived underlying prefix (#383, existing bug on
  // main from #388): left behind otherwise, a later run's own tickers never
  // collide with these (widened above), but reference data never cleaned up still accumulates
  // across every CI run against the same database.
  for (const underlying of seededUnderlyings.splice(0)) {
    await db.delete(optionDailyPrices).where(like(optionDailyPrices.ticker, `${underlying}%`));
    await db.delete(optionSeries).where(eq(optionSeries.underlying, underlying));
    await db.delete(candles).where(eq(candles.ticker, underlying));
    await db.delete(corporateActionFactors).where(eq(corporateActionFactors.ticker, underlying));
  }
});

async function recordFactor(
  market: Market,
  factor: string,
  exDate: string = SESSIONS[1] ?? "",
): Promise<void> {
  await upsertCorporateActionFactor(getDb(), {
    ticker: tickerSchema.parse(market.underlying),
    exDate,
    asOf: new Date(`${exDate}T13:00:00.000Z`),
    factor: decimalStringSchema.parse(factor),
  });
}

async function signIn(label: string): Promise<CurrentUser> {
  const email = `fetha-roll-actions-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Test User",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  currentUser = row;
  return currentUser;
}

async function openShortCall(market: Market): Promise<string> {
  const recorded = await recordFillAction({
    portfolioId: await realId(),
    ticker: market.currentTicker,
    side: "sell",
    quantity: "100",
    price: "2,00",
    session: OPENED_SESSION,
    costs: "0,00",
  });
  expect(recorded).toEqual({ status: "ok" });
  const user0 = currentUser;
  if (!user0) throw new Error("fixture setup failed");
  const fill = (await (await realLedger(getDb(), user0)).listFills()).find(
    (candidate) => candidate.ticker === market.currentTicker,
  );
  if (!fill) throw new Error("fixture setup failed");
  const grouped = await groupFillsAction({
    portfolioId: await realId(),
    fillIds: [fill.id],
    operationId: null,
  });
  expect(grouped.status).toBe("ok");
  const operation = (await (await realLedger(getDb(), user0)).listOperations()).find(
    (candidate) => candidate.underlying === market.underlying,
  );
  if (!operation) throw new Error("fixture setup failed");
  return operation.id;
}

// A ticker that traded, and fully netted to zero, earlier in the operation's own fill history
// (#382): a round trip on `closedTicker`, grouped into the same operation as the
// still-open short call.
async function addClosedTickerHistory(market: Market, operationId: string): Promise<void> {
  const user0 = currentUser;
  if (!user0) throw new Error("fixture setup failed");
  const db = getDb();
  const repository = await realLedger(db, user0);

  const opened = await recordFillAction({
    portfolioId: await realId(),
    ticker: market.closedTicker,
    side: "sell",
    quantity: "100",
    price: "1,50",
    session: OPENED_SESSION,
    costs: "0,00",
  });
  expect(opened).toEqual({ status: "ok" });
  const openFill = (await repository.listFills()).find(
    (candidate) => candidate.ticker === market.closedTicker && candidate.operationId === null,
  );
  if (!openFill) throw new Error("fixture setup failed");
  expect(
    (await groupFillsAction({ portfolioId: await realId(), fillIds: [openFill.id], operationId }))
      .status,
  ).toBe("ok");

  const closed = await recordFillAction({
    portfolioId: await realId(),
    ticker: market.closedTicker,
    side: "buy",
    quantity: "100",
    price: "1,00",
    session: ANCHOR_SESSION,
    costs: "0,00",
  });
  expect(closed).toEqual({ status: "ok" });
  const closeFill = (await repository.listFills()).find(
    (candidate) => candidate.ticker === market.closedTicker && candidate.operationId === null,
  );
  if (!closeFill) throw new Error("fixture setup failed");
  expect(
    (await groupFillsAction({ portfolioId: await realId(), fillIds: [closeFill.id], operationId }))
      .status,
  ).toBe("ok");
}

describe("buildRollProposalAction", () => {
  it("proposes closing the current short call and opening the next monthly expiry's nearest strike", async () => {
    const market = await seedMarket();
    await signIn("build-ok");
    const operationId = await openShortCall(market);

    const result = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.proposal.underlying).toBe(market.underlying);
    expect(result.proposal.orders).toEqual([
      expect.objectContaining({
        action: "close",
        ticker: market.currentTicker,
        side: "buy",
        quantity: 100,
        price: "1.500000",
      }),
      expect.objectContaining({
        action: "open",
        ticker: market.nextTicker,
        side: "sell",
        quantity: 100,
        price: "1.000000",
      }),
    ]);
    // Closing (buying back) the short call at its own market close costs 100 * R$ 1,50 =
    // R$ 150,00; opening the next one at its own close brings in 100 * R$ 1,00 = R$ 100,00: a
    // net debit of R$ 50,00 (#382).
    expect(result.proposal.netCreditDebitCentavos).toBe(-5000);
  });

  it("refuses as unpriceable when the held ticker has no market price", async () => {
    const market = await seedMarket({ skipCurrentPrice: true });
    await signIn("build-unpriceable");
    const operationId = await openShortCall(market);

    const result = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(result).toEqual({ status: "error", error: "unpriceable" });
  });

  it("refuses an operation with no option leg", async () => {
    const market = await seedMarket();
    const owner = await signIn("no-option-legs");
    const recorded = await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "100",
      price: "30,00",
      session: OPENED_SESSION,
      costs: "0,00",
    });
    expect(recorded).toEqual({ status: "ok" });
    const fill = (await (await realLedger(getDb(), owner)).listFills())[0];
    if (!fill) throw new Error("fixture setup failed");
    await groupFillsAction({ portfolioId: await realId(), fillIds: [fill.id], operationId: null });
    const operation = (await (await realLedger(getDb(), owner)).listOperations())[0];
    if (!operation) throw new Error("fixture setup failed");

    const result = await buildRollProposalAction({
      portfolioId: await realId(),
      operationId: operation.id,
    });
    expect(result).toEqual({ status: "error", error: "no_option_legs" });
  });

  it("refuses an operation that belongs to another user", async () => {
    const market = await seedMarket();
    await signIn("iso-a");
    const operationId = await openShortCall(market);
    await signIn("iso-b");

    const result = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(result).toEqual({ status: "error", error: "not_found" });
  });
});

describe("recordRollAction", () => {
  it("closes the source operation and opens a new one linked to it", async () => {
    const market = await seedMarket();
    const owner = await signIn("record-ok");
    const operationId = await openShortCall(market);

    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(proposal.status).toBe("ok");
    if (proposal.status !== "ok") return;

    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs: "0,00",
    });
    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;

    const operations = await (await realLedger(getDb(), owner)).listOperations();
    const source = operations.find((candidate) => candidate.id === operationId);
    const created = operations.find((candidate) => candidate.id === result.newOperationId);
    expect(source).toMatchObject({ status: "closed", rolledFromOperationId: null });
    expect(created).toMatchObject({ status: "open", rolledFromOperationId: operationId });
  });

  it("stamps the roll with the user's own execution session, not the pricing session (#382)", async () => {
    const market = await seedMarket();
    const owner = await signIn("record-session");
    const operationId = await openShortCall(market);

    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(proposal.status).toBe("ok");
    if (proposal.status !== "ok") return;

    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs: "0,00",
    });
    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;

    expect(EXECUTION_SESSION).not.toBe(ANCHOR_SESSION);
    const repository = await realLedger(getDb(), owner);
    const operations = await repository.listOperations();
    const source = operations.find((candidate) => candidate.id === operationId);
    const created = operations.find((candidate) => candidate.id === result.newOperationId);
    expect(source?.closedAt).toBe(EXECUTION_SESSION);
    expect(created?.openedAt).toBe(EXECUTION_SESSION);
    const fills = await repository.listFills();
    const newFills = fills.filter((fill) => fill.operationId === result.newOperationId);
    expect(newFills.length).toBeGreaterThan(0);
    expect(newFills.every((fill) => fill.session === EXECUTION_SESSION)).toBe(true);
  });

  it("refuses an execution session earlier than the source operation's own last fill", async () => {
    const market = await seedMarket();
    await signIn("record-early-session");
    const operationId = await openShortCall(market);
    await getDb()
      .insert(tradingSessions)
      .values({
        date: EARLY_SESSION,
        open: new Date(`${EARLY_SESSION}T13:00:00.000Z`),
        close: new Date(`${EARLY_SESSION}T20:00:00.000Z`),
      })
      .onConflictDoNothing();

    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(proposal.status).toBe("ok");
    if (proposal.status !== "ok") return;

    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs: "0,00",
    });
    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EARLY_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });
    expect(result).toEqual({ status: "error", error: "invalid" });
  });

  it("rolls an operation whose history has a now-closed option ticker (#382)", async () => {
    const market = await seedMarket();
    const owner = await signIn("record-closed-ticker-history");
    const operationId = await openShortCall(market);
    await addClosedTickerHistory(market, operationId);

    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(proposal.status).toBe("ok");
    if (proposal.status !== "ok") return;

    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs: "0,00",
    });
    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;

    const operations = await (await realLedger(getDb(), owner)).listOperations();
    expect(operations.find((candidate) => candidate.id === operationId)?.status).toBe("closed");
    expect(operations.find((candidate) => candidate.id === result.newOperationId)?.status).toBe(
      "open",
    );
  });

  it("refuses a session that has not opened yet", async () => {
    const market = await seedMarket();
    await signIn("record-future-session");
    const operationId = await openShortCall(market);

    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(proposal.status).toBe("ok");
    if (proposal.status !== "ok") return;

    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs: "0,00",
    });
    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: NEXT_EXPIRY,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });
    expect(result).toEqual({ status: "error", error: "invalid" });
  });

  it("refuses when the client's orders no longer match the recomputed roll", async () => {
    const market = await seedMarket();
    await signIn("record-conflict");
    const operationId = await openShortCall(market);

    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    expect(proposal.status).toBe("ok");
    if (proposal.status !== "ok") return;

    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: [
        { ticker: market.currentTicker, side: "buy", quantity: 999, price: "1,00", costs: "0,00" },
      ],
      openingFills: proposal.proposal.orders
        .filter((o) => o.action === "open")
        .map((order) => ({
          ticker: order.ticker,
          side: order.side,
          quantity: order.quantity,
          price: "1,00",
          costs: "0,00",
        })),
    });
    expect(result).toEqual({ status: "error", error: "conflict" });
  });

  it("refuses to record a roll on another user's operation", async () => {
    const market = await seedMarket();
    await signIn("record-iso-a");
    const operationId = await openShortCall(market);
    await signIn("record-iso-b");

    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: [
        { ticker: market.currentTicker, side: "buy", quantity: 100, price: "1,00", costs: "0,00" },
      ],
      openingFills: [
        { ticker: market.nextTicker, side: "sell", quantity: 100, price: "1,00", costs: "0,00" },
      ],
    });
    expect(result).toEqual({ status: "error", error: "not_found" });
  });

  async function rollWithCosts(label: string, costs: string) {
    const market = await seedMarket();
    const owner = await signIn(label);
    const operationId = await openShortCall(market);
    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    if (proposal.status !== "ok") throw new Error("fixture setup failed");
    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs,
    });
    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });
    const ledger = await realLedger(getDb(), owner);
    return { result, ledger, operationId };
  }

  async function adjustedAfterProposal(label: string, factor: string) {
    const market = await seedMarket();
    const owner = await signIn(label);
    const operationId = await openShortCall(market);
    const portfolioId = await realId();
    const proposal = await buildRollProposalAction({ portfolioId, operationId });
    if (proposal.status !== "ok") throw new Error(`fixture setup failed: ${proposal.error}`);
    await recordFactor(market, factor);
    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs: "0,00",
    });
    const result = await recordRollAction({
      portfolioId,
      operationId,
      session: EXECUTION_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });
    const ledger = await realLedger(getDb(), owner);
    return { market, owner, operationId, portfolioId, ledger, result };
  }

  async function sourceRow(owner: CurrentUser, operationId: string) {
    const db = getDb();
    const portfolio = await realPortfolio(db, owner);
    const model = await loadPortfolio(db, owner, portfolio, nowInstant());
    const row = model.operations.find((entry) => entry.operation.id === operationId);
    if (!row) throw new Error("fixture setup failed");
    const pending = model.pendingSettlements.find((entry) => entry.operation.id === operationId);
    return { row, pending };
  }

  // The refusal's own message: record what was traded, add the closing order, group the opening one.
  async function followTheRemedy(
    at: Awaited<ReturnType<typeof adjustedAfterProposal>>,
    quantity: string,
  ) {
    const { market, portfolioId, operationId, ledger } = at;
    for (const [ticker, side, price] of [
      [market.currentTicker, "buy", "0,50"],
      [market.nextTicker, "sell", "1,00"],
    ] as const) {
      const order = { portfolioId, ticker, side, quantity, price, costs: "0,00" };
      expect(await recordFillAction({ ...order, session: EXECUTION_SESSION })).toEqual({
        status: "ok",
      });
    }
    const loose = (await ledger.listFills()).filter((fill) => fill.operationId === null);
    const idsOf = (ticker: string) =>
      loose.filter((fill) => fill.ticker === ticker).map((fill) => fill.id);
    expect(
      await groupFillsAction({ portfolioId, fillIds: idsOf(market.currentTicker), operationId }),
    ).toEqual({ status: "ok" });
    expect(
      await groupFillsAction({
        portfolioId,
        fillIds: idsOf(market.nextTicker),
        operationId: null,
      }),
    ).toEqual({ status: "ok" });
  }

  it.each([
    { label: "record-bonus-stale", factor: "0.97087379", error: "conflict" },
    { label: "record-split-stale", factor: "0.500000", error: "conflict" },
    { label: "record-factor-corrupt", factor: "0", error: "corporate_action" },
  ])(
    "refuses orders proposed before the factor arrived (factor $factor)",
    async ({ label, factor, error }) => {
      const { result, ledger, operationId } = await adjustedAfterProposal(label, factor);

      expect(result).toEqual({ status: "error", error });
      expect(await ledger.listFills()).toHaveLength(1);
      expect(await ledger.listOperations()).toEqual([
        expect.objectContaining({ id: operationId, status: "open" }),
      ]);
    },
  );

  it("says a corporate action when the ex-date falls after the executed session", async () => {
    const market = await seedMarket();
    const owner = await signIn("record-split-after-session");
    const operationId = await openShortCall(market);
    await recordFactor(market, "0.500000", SESSIONS[4] ?? "");
    clockAfterCloseOf(SESSIONS[5] ?? "");
    const order = { quantity: 200, price: "1,00", costs: "0,00" };

    const result = await recordRollAction({
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: [{ ...order, ticker: market.currentTicker, side: "buy" }],
      openingFills: [{ ...order, ticker: market.nextTicker, side: "sell" }],
    });

    expect(result).toEqual({ status: "error", error: "corporate_action" });
    expect(await (await realLedger(getDb(), owner)).listFills()).toHaveLength(1);
  });

  it("closes the operation by the remedy after an exact 2:1 split", async () => {
    const at = await adjustedAfterProposal("remedy-split", "0.500000");
    await followTheRemedy(at, "200");

    const { row } = await sourceRow(at.owner, at.operationId);
    expect(row.operation).toMatchObject({ status: "closed", closedAt: EXECUTION_SESSION });
    // Sold 100 at 2,00 and bought back 200 at 0,50.
    expect(row.realized).toEqual({ kind: "realized", value: 10_000 });
  });

  it("closes by the remedy with the whole contracts a bonus left", async () => {
    const at = await adjustedAfterProposal("remedy-bonus-whole", "0.97560976");
    await followTheRemedy(at, "102");

    const { row } = await sourceRow(at.owner, at.operationId);
    expect(row.operation).toMatchObject({ status: "closed", closedAt: EXECUTION_SESSION });
    // Sold 100 at 2,00 and bought back 102 at 0,50.
    expect(row.realized).toEqual({ kind: "realized", value: 14_900 });
  });

  it.each([
    { label: "remedy-bonus-otm", close: "29.000000", proposed: "expired_worthless" },
    { label: "remedy-bonus-itm", close: "35.000000", proposed: "exercised" },
  ])(
    "settles what a bigger closing order left as worthless, with the underlying at $close",
    async ({ label, close, proposed }) => {
      const at = await adjustedAfterProposal(label, "0.97560976");
      await followTheRemedy(at, "104");
      const { market, owner, operationId, portfolioId } = at;

      const left = await sourceRow(owner, operationId);
      expect(left.row.operation.status).toBe("open");
      expect(left.row.realized).toBeNull();
      expect(left.row.state?.legs).toEqual([
        expect.objectContaining({ ticker: market.currentTicker, side: "buy", quantity: 2 }),
      ]);

      await upsertDailyCandles(
        getDb(),
        CURRENT_EXPIRY,
        new Date(`${CURRENT_EXPIRY}T20:00:00.000Z`),
        [
          cotahistStockRowSchema.parse({
            kind: "stock",
            session: CURRENT_EXPIRY,
            ticker: market.underlying,
            open: close,
            high: close,
            low: close,
            average: close,
            close,
            trades: 100,
            tradedQuantity: 10000,
          }),
        ],
      );
      clockAfterCloseOf(CURRENT_EXPIRY);
      const { pending } = await sourceRow(owner, operationId);
      expect(pending?.proposal?.legs.map((leg) => leg.outcome)).toEqual([proposed]);

      expect(
        await confirmSettlementAction({
          portfolioId,
          operationId,
          basis: pending?.basis,
          choices: [
            {
              ticker: market.currentTicker,
              outcome: "expired_worthless",
              price: "30,00",
              costs: "",
              quantity: 2,
              cashSettlementValue: null,
            },
          ],
        }),
      ).toEqual({ status: "ok" });

      const { row } = await sourceRow(owner, operationId);
      expect(row.operation).toMatchObject({ status: "expired", closedAt: CURRENT_EXPIRY });
      // Sold 100 at 2,00 and bought back 104 at 0,50: the cash that actually moved.
      expect(row.realized).toEqual({ kind: "realized", value: 14_800 });
    },
  );

  it("leaves no remainder after a clean 10% bonus stored at 8 decimals (#505)", async () => {
    const at = await adjustedAfterProposal("remedy-clean-bonus", "0.90909091");
    await followTheRemedy(at, "110");

    const { row } = await sourceRow(at.owner, at.operationId);
    expect(row.operation).toMatchObject({ status: "closed", closedAt: EXECUTION_SESSION });
    // Sold 100 at 2,00 and bought back 110 at 0,50.
    expect(row.realized).toEqual({ kind: "realized", value: 14_500 });
  });

  it("proposes and records a covered call whose stock came before a bonus and call after it", async () => {
    const market = await seedMarket();
    const owner = await signIn("covered-after-bonus");
    const portfolioId = await realId();
    const order = { portfolioId, quantity: "100", costs: "0,00" };
    for (const fill of [
      { ticker: market.underlying, side: "buy", price: "30,00", session: OPENED_SESSION },
      { ticker: market.currentTicker, side: "sell", price: "2,00", session: ANCHOR_SESSION },
    ] as const) {
      expect(await recordFillAction({ ...order, ...fill })).toEqual({ status: "ok" });
    }
    const ledger = await realLedger(getDb(), owner);
    const fillIds = (await ledger.listFills()).map((fill) => fill.id);
    expect(await groupFillsAction({ portfolioId, fillIds, operationId: null })).toEqual({
      status: "ok",
    });
    const [source] = await ledger.listOperations();
    const operationId = source?.id ?? "";
    await recordFactor(market, "0.97087379");

    const proposal = await buildRollProposalAction({ portfolioId, operationId });
    if (proposal.status !== "ok") throw new Error(`expected a proposal, got ${proposal.error}`);
    const toInput = (entry: (typeof proposal.proposal.orders)[number]) => ({
      ticker: entry.ticker,
      side: entry.side,
      quantity: entry.quantity,
      price: "1,00",
      costs: "0,00",
    });
    const result = await recordRollAction({
      portfolioId,
      operationId,
      session: EXECUTION_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    });

    expect(result).toMatchObject({ status: "ok" });
  });

  it("is refused at the proposal when the factor cannot be applied", async () => {
    const market = await seedMarket();
    await signIn("propose-corrupt");
    const operationId = await openShortCall(market);
    await recordFactor(market, "0");

    expect(await buildRollProposalAction({ portfolioId: await realId(), operationId })).toEqual({
      status: "error",
      error: "corporate_action",
    });
  });

  it.each([
    { label: "across-bonus", factor: "0.97087379", quantity: 103 },
    { label: "across-split", factor: "0.500000", quantity: 200 },
  ])(
    "rolls across a split and closes the source (factor $factor)",
    async ({ label, factor, quantity }) => {
      const market = await seedMarket();
      const owner = await signIn(label);
      const operationId = await openShortCall(market);
      await recordFactor(market, factor);
      const portfolioId = await realId();

      const proposal = await buildRollProposalAction({ portfolioId, operationId });
      if (proposal.status !== "ok") throw new Error(`expected a proposal, got ${proposal.error}`);
      expect(proposal.proposal.orders.map((order) => order.quantity)).toEqual([quantity, quantity]);
      const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
        ticker: order.ticker,
        side: order.side,
        quantity: order.quantity,
        price: "1,00",
        costs: "0,00",
      });
      const result = await recordRollAction({
        portfolioId,
        operationId,
        session: EXECUTION_SESSION,
        closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
        openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
      });

      expect(result).toMatchObject({ status: "ok" });
      const { row } = await sourceRow(owner, operationId);
      expect(row.operation).toMatchObject({ status: "closed", closedAt: EXECUTION_SESSION });
    },
  );

  it("asks for a blank cost on the real portfolio and writes nothing", async () => {
    const { result, ledger, operationId } = await rollWithCosts("record-blank-costs", "  ");

    expect(result).toEqual({ status: "error", error: "costs_required" });
    expect(await ledger.listFills()).toHaveLength(1);
    expect(await ledger.listOperations()).toEqual([
      expect.objectContaining({ id: operationId, status: "open" }),
    ]);
  });

  it.each([
    { label: "record-zero-costs", costs: "0,00", centavos: 0 },
    { label: "record-typed-costs", costs: "1,23", centavos: 123 },
  ])("records a cost of $costs as typed", async ({ label, costs, centavos }) => {
    const { result, ledger } = await rollWithCosts(label, costs);
    if (result.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(result)}`);

    const added = (await ledger.listFills()).filter((fill) => fill.session === EXECUTION_SESSION);
    expect(added.map((fill) => fill.costsCentavos)).toEqual([centavos, centavos]);
  });
});

describe("recording a roll whose closing order was already imported (#561)", () => {
  async function withImportedClose(label: string) {
    const market = await seedMarket();
    const owner = await signIn(label);
    const operationId = await openShortCall(market);
    const repository = await realLedger(getDb(), owner);
    const { ids } = await repository.insertFills([
      importedFill({
        ticker: market.currentTicker,
        side: "buy",
        quantity: 100,
        price: "1",
        session: EXECUTION_SESSION,
        expiry: CURRENT_EXPIRY,
      }),
    ]);
    const proposal = await buildRollProposalAction({ portfolioId: await realId(), operationId });
    if (proposal.status !== "ok") throw new Error("fixture setup failed");
    const toInput = (order: (typeof proposal.proposal.orders)[number]) => ({
      ticker: order.ticker,
      side: order.side,
      quantity: order.quantity,
      price: "1,00",
      costs: "1,00",
    });
    const input = {
      portfolioId: await realId(),
      operationId,
      session: EXECUTION_SESSION,
      closingFills: proposal.proposal.orders.filter((o) => o.action === "close").map(toInput),
      openingFills: proposal.proposal.orders.filter((o) => o.action === "open").map(toInput),
    };
    return { market, repository, operationId, storedId: ids[0] ?? "", input };
  }

  it("writes nothing until answered, then keeps one closing trade and links the roll", async () => {
    const { market, repository, operationId, input } = await withImportedClose("roll-repeat");
    const before = await repository.listFills();

    const first = await recordRollAction(input);
    expect.soft(first.status).toBe("review");
    const closingOf = async () =>
      (await repository.listFills()).filter(
        (fill) => fill.ticker === market.currentTicker && fill.side === "buy",
      );
    expect(await closingOf()).toHaveLength(1);
    if (first.status !== "review") return;
    expect(await repository.listFills()).toEqual(before);
    expect((await repository.listOperations()).map((o) => o.status)).toEqual(["open"]);

    const confirmed = await recordRollAction({
      ...input,
      repeats: { basis: first.basis, different: [] },
    });
    expect(confirmed.status).toBe("ok");
    if (confirmed.status !== "ok") return;
    expect(await closingOf()).toMatchObject([
      { source: "manual", costsCentavos: 100, operationId },
    ]);
    const created = (await repository.listOperations()).find(
      (candidate) => candidate.id === confirmed.newOperationId,
    );
    expect(created).toMatchObject({ rolledFromOperationId: operationId });
  });

  it("refuses to take an imported closing fill out of another operation", async () => {
    const { market, repository, storedId, input } = await withImportedClose("roll-grouped");
    await repository.group(null, [storedId], () => ({
      ok: true,
      state: {
        underlying: tickerSchema.parse(market.underlying),
        expiry: sessionDateSchema.parse(CURRENT_EXPIRY),
        openedAt: sessionDateSchema.parse(EXECUTION_SESSION),
        status: "open",
        closedAt: null,
      },
    }));
    const before = await repository.listFills();

    const first = await recordRollAction(input);
    if (first.status !== "review") throw new Error(`expected a review, got ${first.status}`);
    expect(
      await recordRollAction({ ...input, repeats: { basis: first.basis, different: [] } }),
    ).toEqual({ status: "error", error: "repeat_in_operation" });
    expect(await repository.listFills()).toEqual(before);
    expect((await repository.listOperations()).map((o) => o.status)).toEqual(["open", "open"]);
  });
});
