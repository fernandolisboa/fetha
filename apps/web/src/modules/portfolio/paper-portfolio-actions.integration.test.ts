import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { and, eq, gt } from "drizzle-orm";
import { decimalStringSchema, quantitySchema } from "@fetha/contracts";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import {
  afterCloseOf,
  duringSession,
  randomUnderlying,
  seedPaperMarket,
  type PaperMarket,
} from "@/db/test/paper-market";
import { paperPortfolio, realPortfolio, settlementBasisOf } from "@/db/test/portfolio";
import { accessLog } from "@/modules/audit/schema";
import {
  candles,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";
import { user } from "@/modules/auth/schema";

import { paperFillCosts } from "./paper-costs";

let currentUser: CurrentUser | null = null;

vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  return {
    ...actual,
    forCurrentUser: <T extends UserScopedRepository>(
      db: Database,
      Repository: new (db: Database, user: CurrentUser) => T,
    ): Promise<T> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(new Repository(db, currentUser));
    },
    requireUser: (): Promise<CurrentUser> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(currentUser);
    },
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));

const {
  confirmAllSettlementsAction,
  confirmSettlementAction,
  deleteFillAction,
  groupFillsAction,
  paperFillDefaultsAction,
  recordFillAction,
  ungroupOperationAction,
} = await import("./portfolio-actions");
const { buildRollProposalAction, recordRollAction } = await import("./roll/roll-actions");
const { createPaperPortfolioAction } = await import("./portfolios-actions");
const { getMyPortfolio } = await import("./portfolio-queries");
const { PortfolioRepository } = await import("./portfolio-repository");
const { PortfoliosRepository } = await import("./portfolios-repository");

const createdEmails: string[] = [];
const seededMarkets: PaperMarket[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  for (const market of seededMarkets.splice(0)) {
    await market.cleanup();
  }
});

async function signUp(label: string): Promise<CurrentUser> {
  const email = `fetha-paper-actions-${label}-${crypto.randomUUID()}@example.com`;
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
  return row;
}

interface Market extends PaperMarket {
  call: string;
  deepCall: string;
}

async function seedMarket(): Promise<Market> {
  const underlying = randomUnderlying("Y");
  const call = `${underlying.slice(0, 4)}C320`;
  const deepCall = `${underlying.slice(0, 4)}C180`;
  const market = await seedPaperMarket(getDb(), underlying, () => [
    { ticker: call, strike: "32.00000000", close: "1.500000" },
    { ticker: deepCall, strike: "18.00000000", close: "12.000000" },
  ]);
  seededMarkets.push(market);
  return { ...market, call, deepCall };
}

// Inside a session: after its 13:00Z open, before its 20:00Z close.
describe("a paper fill (docs/adr/0085 'Paper fills')", () => {
  it("defaults to the reference close and the cost model's costs, and accepts an override", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("defaults");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);

    expect(
      await paperFillDefaultsAction({
        portfolioId: paper.id,
        ticker: market.underlying,
        side: "buy",
        quantity: "100",
      }),
    ).toEqual({
      status: "ok",
      session: tradeDay,
      price: "30.000000",
      costsCentavos: 90,
      lastClose: { session: tradeDay, price: "30.000000" },
    });

    const base = { portfolioId: paper.id, session: tradeDay, costs: "" };
    expect(
      await recordFillAction({
        ...base,
        ticker: market.underlying,
        side: "buy",
        quantity: "100",
        price: "",
      }),
    ).toEqual({ status: "ok" });
    expect(
      await recordFillAction({
        ...base,
        ticker: market.call,
        side: "sell",
        quantity: "100",
        price: "",
      }),
    ).toEqual({ status: "ok" });
    expect(
      await recordFillAction({
        ...base,
        ticker: market.underlying,
        side: "buy",
        quantity: "100",
        price: "31,00",
      }),
    ).toEqual({ status: "ok" });

    const fills = await new PortfolioRepository(getDb(), owner, paper).listFills();
    expect(
      fills.map(({ ticker, side, price, costsCentavos, source, session }) => ({
        ticker,
        side,
        price,
        costsCentavos,
        source,
        session,
      })),
    ).toEqual([
      {
        ticker: market.underlying,
        side: "buy",
        price: "30.000000",
        costsCentavos: 90,
        source: "paper",
        session: tradeDay,
      },
      {
        ticker: market.call,
        side: "sell",
        price: "1.500000",
        costsCentavos: 119,
        source: "paper",
        session: tradeDay,
      },
      {
        ticker: market.underlying,
        side: "buy",
        price: "31.000000",
        costsCentavos: 93,
        source: "paper",
        session: tradeDay,
      },
    ]);
    expect(
      await new PortfolioRepository(
        getDb(),
        owner,
        await realPortfolio(getDb(), owner),
      ).listFills(),
    ).toEqual([]);
  });

  it("refuses an unknown ticker, a session outside the window and a blank price on the real portfolio", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("refusals");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const fill = { side: "buy", quantity: "100", price: "", costs: "" };

    expect(
      await recordFillAction({
        ...fill,
        portfolioId: paper.id,
        ticker: "QQQQ3",
        session: tradeDay,
      }),
    ).toEqual({ status: "error", error: "unknown_instrument" });
    expect(
      await paperFillDefaultsAction({
        portfolioId: paper.id,
        ticker: "QQQQ3",
        side: "buy",
        quantity: "100",
      }),
    ).toEqual({ status: "error", error: "unknown_instrument" });
    expect(
      await recordFillAction({
        ...fill,
        portfolioId: paper.id,
        ticker: market.underlying,
        session: market.sessions[1],
      }),
    ).toEqual({ status: "error", error: "not_paper_session" });
    expect(
      await recordFillAction({
        ...fill,
        portfolioId: (await realPortfolio(getDb(), owner)).id,
        ticker: market.underlying,
        session: tradeDay,
        costs: "0,00",
      }),
    ).toEqual({ status: "error", error: "invalid_input" });
    expect(await new PortfolioRepository(getDb(), owner, paper).listFills()).toEqual([]);
  });
});

describe("Confirmar tudo (docs/adr/0085 'Settlement')", () => {
  it("settles every expired paper operation as proposed, and is refused on the real portfolio", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("settle-all");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner, "Travas", 5_000_000);
    const base = { portfolioId: paper.id, session: tradeDay, price: "", costs: "" };
    await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: "100" });
    await recordFillAction({ ...base, ticker: market.call, side: "sell", quantity: "100" });
    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const fillIds = (await ledger.listFills()).map((fill) => fill.id);
    expect(
      await groupFillsAction({ portfolioId: paper.id, fillIds, operationId: null }),
    ).toMatchObject({ status: "ok" });

    afterCloseOf(market.sessions[9] ?? "");
    expect(
      await confirmAllSettlementsAction({ portfolioId: (await realPortfolio(getDb(), owner)).id }),
    ).toEqual({ status: "error", error: "not_found" });
    expect(await confirmAllSettlementsAction({ portfolioId: paper.id })).toEqual({
      status: "ok",
      settled: 1,
      failed: 0,
    });
    const [operation] = await ledger.listOperations();
    expect(operation).toMatchObject({ status: "expired", closedAt: market.expiry });
    const settlement = (await ledger.listFills()).filter((fill) => fill.session === market.expiry);
    // Assigned at 32: R$ 3.200,00 of shares delivered at 0,0300% = R$ 0,96 (docs/adr/0085
    // "Settlement").
    expect(
      settlement.map(({ ticker, side, quantity, price, costsCentavos }) => ({
        ticker,
        side,
        quantity,
        price,
        costsCentavos,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          ticker: market.underlying,
          side: "sell",
          quantity: 100,
          price: "32.000000",
          costsCentavos: 96,
        },
      ]),
    );
  });
});

describe("settling one paper operation (docs/adr/0085 'Settlement')", () => {
  it("charges the default cost model on a blank cost, at the typed delivery price", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("settle-blank");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const base = { portfolioId: paper.id, session: tradeDay, price: "", costs: "" };
    await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: "100" });
    await recordFillAction({ ...base, ticker: market.call, side: "sell", quantity: "100" });
    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const fillIds = (await ledger.listFills()).map((fill) => fill.id);
    await groupFillsAction({ portfolioId: paper.id, fillIds, operationId: null });
    const [operation] = await ledger.listOperations();
    if (!operation) throw new Error("fixture setup failed");
    afterCloseOf(market.sessions[9] ?? "");

    expect(
      await confirmSettlementAction({
        portfolioId: paper.id,
        operationId: operation.id,
        basis: await settlementBasisOf(getDb(), currentUser, operation.id),
        choices: [
          {
            ticker: market.call,
            outcome: "assigned",
            price: "40,00",
            costs: "",
            quantity: 100,
            cashSettlementValue: null,
          },
        ],
      }),
    ).toEqual({ status: "ok" });
    const delivered = (await ledger.listFills()).find(
      (fill) => fill.session === market.expiry && fill.ticker === market.underlying,
    );
    // R$ 4.000,00 of shares delivered at 0,0300% = R$ 1,20.
    expect(delivered?.costsCentavos).toBe(120);
  });
});

describe("no look-ahead once today's session has opened (docs/adr/0085 'Paper fills')", () => {
  it("refuses a blank price, shows the last close only as a hint, and books the user's own price", async () => {
    const market = await seedMarket();
    const closed = market.sessions[2] ?? "";
    const today = market.sessions[3] ?? "";
    duringSession(today);
    const owner = await signUp("look-ahead");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const fill = { portfolioId: paper.id, ticker: market.underlying, side: "buy", quantity: "100" };

    expect(await recordFillAction({ ...fill, session: today, price: "", costs: "" })).toEqual({
      status: "error",
      error: "price_required",
    });
    expect(await recordFillAction({ ...fill, session: closed, price: "", costs: "" })).toEqual({
      status: "error",
      error: "not_paper_session",
    });
    expect(await paperFillDefaultsAction(fill)).toEqual({
      status: "ok",
      session: today,
      price: null,
      costsCentavos: null,
      lastClose: { session: closed, price: "30.000000" },
    });
    expect(await recordFillAction({ ...fill, session: today, price: "31,00", costs: "" })).toEqual({
      status: "ok",
    });
    const [booked] = await new PortfolioRepository(getDb(), owner, paper).listFills();
    expect(booked).toMatchObject({ session: today, price: "31.000000", costsCentavos: 93 });
  });

  it("costs a typed price as an option on a series first listed today", async () => {
    const market = await seedMarket();
    const today = market.sessions[3] ?? "";
    const listedToday = `${market.underlying.slice(0, 4)}C340`;
    await getDb()
      .insert(optionSeries)
      .values({
        isin: `ISIN-${listedToday}`,
        ticker: listedToday,
        underlying: market.underlying,
        right: "call",
        strike: "34.00000000",
        expiry: market.expiry,
        style: "european",
        asOf: new Date(`${today}T13:00:00.000Z`),
      });
    onTestFinished(async () => {
      await getDb().delete(optionSeries).where(eq(optionSeries.ticker, listedToday));
    });
    duringSession(today);
    const owner = await signUp("listed-today");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);

    expect(
      await recordFillAction({
        portfolioId: paper.id,
        ticker: listedToday,
        side: "sell",
        quantity: "100",
        session: today,
        price: "1,00",
        costs: "",
      }),
    ).toEqual({ status: "ok" });
    // R$ 100,00 at the option rate 0,1340% = R$ 0,13, plus R$ 0,99 brokerage.
    const [booked] = await new PortfolioRepository(getDb(), owner, paper).listFills();
    expect(booked).toMatchObject({
      ticker: listedToday,
      assetClass: "option",
      session: today,
      costsCentavos: 112,
    });
  });

  it("books only on today: the latest closed session is refused even with the user's own price", async () => {
    const market = await seedMarket();
    const closed = market.sessions[2] ?? "";
    duringSession(market.sessions[3] ?? "");
    const owner = await signUp("today-only");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const fill = { portfolioId: paper.id, ticker: market.underlying, side: "buy", quantity: "100" };

    expect(
      await recordFillAction({ ...fill, session: closed, price: "30,00", costs: "0,90" }),
    ).toEqual({ status: "error", error: "not_paper_session" });
    expect(await new PortfolioRepository(getDb(), owner, paper).listFills()).toEqual([]);
  });
});

describe("reference prices (docs/adr/0085 'Paper fills')", () => {
  it("slips an option's reference against its side and asks for a price over a close carried from an earlier session", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("slippage");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const option = { portfolioId: paper.id, ticker: market.deepCall, quantity: "100" };

    // R$ 12,00 slips 0,1% to R$ 12,012 bought (R$ 12,01) and R$ 11,988 sold (R$ 11,99); costs
    // at the slipped price: R$ 1.201,00 at 0,1340% = R$ 1,61, plus R$ 0,99.
    expect(await paperFillDefaultsAction({ ...option, side: "buy" })).toMatchObject({
      price: "12.01",
      costsCentavos: 260,
    });
    expect(await paperFillDefaultsAction({ ...option, side: "sell" })).toMatchObject({
      price: "11.99",
    });

    // The series last traded on the trade day: no reference at the later close, so the user is
    // asked for a price, the last close shown as a hint, instead of a dead end.
    afterCloseOf(market.sessions[4] ?? "");
    expect(await paperFillDefaultsAction({ ...option, side: "buy" })).toEqual({
      status: "ok",
      session: market.sessions[4],
      price: null,
      costsCentavos: null,
      lastClose: { session: tradeDay, price: "12.000000" },
    });
    expect(
      await recordFillAction({
        ...option,
        side: "buy",
        session: market.sessions[4],
        price: "",
        costs: "",
      }),
    ).toEqual({ status: "error", error: "price_required" });

    // The user's own price needs no reference, so blank costs come from the cost model at it:
    // R$ 1.200,00 at 0,1340% = R$ 1,61, plus R$ 0,99.
    expect(
      await recordFillAction({
        ...option,
        side: "buy",
        session: market.sessions[4],
        price: "12,00",
        costs: "",
      }),
    ).toEqual({ status: "ok" });
    const [booked] = await new PortfolioRepository(getDb(), owner, paper).listFills();
    expect(booked).toMatchObject({
      session: market.sessions[4],
      price: "12.000000",
      costsCentavos: 260,
    });
  });
});

describe("input bounds", () => {
  it("answers invalid_quantity for a quantity above 1.000.000 instead of throwing", async () => {
    const owner = await signUp("quantity");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const fill = { portfolioId: paper.id, ticker: "PETR4", side: "buy" };
    expect(
      await recordFillAction({
        ...fill,
        quantity: "1.000.001",
        price: "30",
        session: "2026-09-15",
        costs: "",
      }),
    ).toEqual({ status: "error", error: "invalid_quantity" });
    expect(await paperFillDefaultsAction({ ...fill, quantity: "1.000.001" })).toEqual({
      status: "error",
      error: "invalid_quantity",
    });
    expect(await paperFillDefaultsAction({ ...fill, quantity: "1e400" })).toEqual({
      status: "error",
      error: "invalid_quantity",
    });
  });
});

describe("starting cash (docs/adr/0085 'Starting cash')", () => {
  it("accepts up to R$ 1 bilhão and answers invalid_input beyond it, however many digits", async () => {
    const owner = await signUp("starting-cash");
    currentUser = owner;
    for (const startingCash of [
      "1.000.000.000,01",
      "90071992547409,93",
      "999999999999999999999,99",
      "1".repeat(25),
    ]) {
      expect(await createPaperPortfolioAction({ name: "Grande", startingCash })).toEqual({
        status: "error",
        error: "invalid_input",
      });
    }

    const created = await createPaperPortfolioAction({
      name: "Bilionária",
      startingCash: "1.000.000.000,00",
    });
    if (created.status !== "ok") throw new Error(`expected ok, got ${created.error}`);
    const portfolio = await new PortfoliosRepository(getDb(), owner).resolve(created.portfolioId);
    expect(portfolio?.startingCashCentavos).toBe(100_000_000_000);
  });
});

describe("a paper roll (docs/adr/0085 'Paper fills')", () => {
  it("books only on the paper session: a past session that has opened is refused", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("roll-session");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await recordFillAction({
      portfolioId: paper.id,
      ticker: market.call,
      side: "sell",
      quantity: "100",
      session: tradeDay,
      price: "",
      costs: "",
    });
    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const [fill] = await ledger.listFills();
    if (!fill) throw new Error("fixture setup failed");
    await groupFillsAction({ portfolioId: paper.id, fillIds: [fill.id], operationId: null });
    const [operation] = await ledger.listOperations();
    if (!operation) throw new Error("fixture setup failed");

    const later = market.sessions[4] ?? "";
    afterCloseOf(later);
    const roll = {
      portfolioId: paper.id,
      operationId: operation.id,
      closingFills: [],
      openingFills: [],
    };
    expect(await recordRollAction({ ...roll, session: tradeDay })).toEqual({
      status: "error",
      error: "not_paper_session",
    });
    expect(await recordRollAction({ ...roll, session: market.sessions[3] })).toEqual({
      status: "error",
      error: "not_paper_session",
    });
    expect(await recordRollAction({ ...roll, session: later })).not.toEqual({
      status: "error",
      error: "not_paper_session",
    });
    expect(await ledger.listFills()).toHaveLength(1);
  });

  it("charges the default cost model on blank costs, at each order's typed price", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    const db = getDb();
    // The next monthly expiry (third Friday) and a series on it that traded on the trade day; the
    // candles after the trade day go so the roll is priced on that close.
    const nextExpiry = "1988-04-15";
    const nextCall = `${market.underlying.slice(0, 4)}D320`;
    onTestFinished(async () => {
      await db.delete(optionDailyPrices).where(eq(optionDailyPrices.ticker, nextCall));
      await db.delete(optionSeries).where(eq(optionSeries.ticker, nextCall));
      await db.delete(tradingSessions).where(eq(tradingSessions.date, nextExpiry));
    });
    await db
      .delete(candles)
      .where(and(eq(candles.ticker, market.underlying), gt(candles.session, tradeDay)));
    await db
      .insert(tradingSessions)
      .values({
        date: nextExpiry,
        open: new Date(`${nextExpiry}T13:00:00.000Z`),
        close: new Date(`${nextExpiry}T20:00:00.000Z`),
      })
      .onConflictDoNothing();
    await db.insert(optionSeries).values({
      isin: `ISIN-${nextCall}`,
      ticker: nextCall,
      underlying: market.underlying,
      right: "call",
      strike: "32.00000000",
      expiry: nextExpiry,
      style: "european",
      asOf: new Date(`${market.sessions[0] ?? ""}T13:00:00.000Z`),
    });
    await db.insert(optionDailyPrices).values({
      ticker: nextCall,
      session: tradeDay,
      asOf: new Date(`${tradeDay}T20:00:00.000Z`),
      right: "call",
      strike: "32.00000000",
      expiry: nextExpiry,
      average: "2.000000",
      close: "2.000000",
      trades: 10,
      tradedQuantity: 1000,
    });
    afterCloseOf(tradeDay);
    const owner = await signUp("roll-costs");
    currentUser = owner;
    const paper = await paperPortfolio(db, owner);
    await recordFillAction({
      portfolioId: paper.id,
      ticker: market.call,
      side: "sell",
      quantity: "100",
      session: tradeDay,
      price: "",
      costs: "",
    });
    const ledger = new PortfolioRepository(db, owner, paper);
    const [fill] = await ledger.listFills();
    if (!fill) throw new Error("fixture setup failed");
    await groupFillsAction({ portfolioId: paper.id, fillIds: [fill.id], operationId: null });
    const [operation] = await ledger.listOperations();
    if (!operation) throw new Error("fixture setup failed");

    const result = await recordRollAction({
      portfolioId: paper.id,
      operationId: operation.id,
      session: tradeDay,
      closingFills: [{ ticker: market.call, side: "buy", quantity: 100, price: "1,60", costs: "" }],
      openingFills: [{ ticker: nextCall, side: "sell", quantity: 100, price: "2,10", costs: "" }],
    });
    if (result.status !== "ok") throw new Error(`expected ok, got ${JSON.stringify(result)}`);

    const added = (await ledger.listFills()).filter((candidate) => candidate.id !== fill.id);
    const expected = (side: "buy" | "sell", price: string) =>
      paperFillCosts("option", side, decimalStringSchema.parse(price), quantitySchema.parse(100));
    expect(
      Object.fromEntries(added.map((candidate) => [candidate.ticker, candidate.costsCentavos])),
    ).toEqual({
      [market.call]: expected("buy", "1.6"),
      [nextCall]: expected("sell", "2.1"),
    });
    expect(added.every((candidate) => candidate.costsCentavos > 0)).toBe(true);
  });
});

describe("an archived paper portfolio is read-only (docs/adr/0085 'Rename, archive, delete')", () => {
  it("refuses every ledger write until it is restored", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("archived");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const base = { portfolioId: paper.id, session: tradeDay, price: "", costs: "" };
    await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: "100" });
    await recordFillAction({ ...base, ticker: market.call, side: "sell", quantity: "100" });
    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const [first, second] = (await ledger.listFills()).map((fill) => fill.id);
    await groupFillsAction({ portfolioId: paper.id, fillIds: [first], operationId: null });
    const [operation] = await ledger.listOperations();
    if (!operation || !second) throw new Error("fixture setup failed");
    const portfolios = new PortfoliosRepository(getDb(), owner);
    expect(await portfolios.archive(paper)).toEqual({ ok: true });

    const notFound = { status: "error", error: "not_found" };
    expect(
      await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: "1" }),
    ).toEqual(notFound);
    expect(
      await paperFillDefaultsAction({
        portfolioId: paper.id,
        ticker: market.underlying,
        side: "buy",
        quantity: "1",
      }),
    ).toEqual(notFound);
    expect(await deleteFillAction({ portfolioId: paper.id, id: second })).toEqual(notFound);
    expect(
      await groupFillsAction({
        portfolioId: paper.id,
        fillIds: [second],
        operationId: operation.id,
      }),
    ).toEqual(notFound);
    expect(await ungroupOperationAction({ portfolioId: paper.id, id: operation.id })).toEqual(
      notFound,
    );
    expect(
      await confirmSettlementAction({
        portfolioId: paper.id,
        operationId: operation.id,
        basis: await settlementBasisOf(getDb(), currentUser, operation.id),
        choices: [],
      }),
    ).toEqual(notFound);
    expect(await confirmAllSettlementsAction({ portfolioId: paper.id })).toEqual(notFound);
    expect(
      await buildRollProposalAction({ portfolioId: paper.id, operationId: operation.id }),
    ).toEqual(notFound);
    expect(
      await recordRollAction({
        portfolioId: paper.id,
        operationId: operation.id,
        session: tradeDay,
        closingFills: [],
        openingFills: [],
      }),
    ).toEqual(notFound);
    expect(await ledger.listFills()).toHaveLength(2);

    const archived = await portfolios.resolve(paper.id);
    if (!archived) throw new Error("unreachable");
    expect(await portfolios.restore(archived)).toEqual({ ok: true });
    expect(await deleteFillAction({ portfolioId: paper.id, id: second })).toEqual({
      status: "ok",
    });
  });
});

describe("paper portfolio isolation", () => {
  it("user B cannot read, write, mark, settle, roll or group through user A's portfolio id", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const a = await signUp("iso-a");
    const b = await signUp("iso-b");
    currentUser = a;
    const aPaper = await paperPortfolio(getDb(), a, "Do A");
    const base = { portfolioId: aPaper.id, session: tradeDay, price: "", costs: "" };
    await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: "100" });
    await recordFillAction({ ...base, ticker: market.call, side: "sell", quantity: "100" });
    const aLedger = new PortfolioRepository(getDb(), a, aPaper);
    const aFillIds = (await aLedger.listFills()).map((fill) => fill.id);
    await groupFillsAction({ portfolioId: aPaper.id, fillIds: [aFillIds[0]], operationId: null });
    const [aOperation] = await aLedger.listOperations();
    if (!aOperation) throw new Error("fixture setup failed");
    const aRealId = (await realPortfolio(getDb(), a)).id;

    currentUser = b;
    const notFound = { status: "error", error: "not_found" };
    expect(await getMyPortfolio(aPaper.id)).toBeNull();
    expect(await getMyPortfolio(aRealId)).toBeNull();
    expect(
      await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: "1" }),
    ).toEqual(notFound);
    expect(
      await paperFillDefaultsAction({
        portfolioId: aPaper.id,
        ticker: market.underlying,
        side: "buy",
        quantity: "1",
      }),
    ).toEqual(notFound);
    expect(
      await groupFillsAction({
        portfolioId: aPaper.id,
        fillIds: [aFillIds[1]],
        operationId: aOperation.id,
      }),
    ).toEqual(notFound);
    expect(await deleteFillAction({ portfolioId: aPaper.id, id: aFillIds[1] })).toEqual(notFound);
    expect(await ungroupOperationAction({ portfolioId: aPaper.id, id: aOperation.id })).toEqual(
      notFound,
    );
    expect(
      await confirmSettlementAction({
        portfolioId: aPaper.id,
        operationId: aOperation.id,
        basis: await settlementBasisOf(getDb(), currentUser, aOperation.id),
        choices: [],
      }),
    ).toEqual(notFound);
    expect(await confirmAllSettlementsAction({ portfolioId: aPaper.id })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(
      await buildRollProposalAction({ portfolioId: aPaper.id, operationId: aOperation.id }),
    ).toEqual(notFound);
    expect(
      await recordRollAction({
        portfolioId: aPaper.id,
        operationId: aOperation.id,
        session: tradeDay,
        closingFills: [],
        openingFills: [],
      }),
    ).toMatchObject({ status: "error" });

    currentUser = a;
    expect(await aLedger.listFills()).toHaveLength(2);
    expect(await aLedger.listOperations()).toEqual([expect.objectContaining({ status: "open" })]);
    expect(
      await new PortfolioRepository(getDb(), b, await realPortfolio(getDb(), b)).listFills(),
    ).toEqual([]);
  });
});

describe("the access log (ADR-0027)", () => {
  it("records a paper portfolio read exactly like a real one, and nothing for another user's id", async () => {
    const owner = await signUp("access");
    const other = await signUp("access-other");
    const paper = await paperPortfolio(getDb(), owner);
    const reads = (userId: string) =>
      getDb()
        .select({ id: accessLog.id })
        .from(accessLog)
        .where(and(eq(accessLog.userId, userId), eq(accessLog.event, "portfolio_read")));

    currentUser = owner;
    expect((await getMyPortfolio())?.portfolio.kind).toBe("real");
    expect(await reads(owner.id)).toHaveLength(1);
    expect((await getMyPortfolio(paper.id))?.portfolio).toMatchObject({
      id: paper.id,
      kind: "paper",
    });
    expect(await reads(owner.id)).toHaveLength(2);

    currentUser = other;
    expect(await getMyPortfolio(paper.id)).toBeNull();
    expect(await reads(other.id)).toHaveLength(0);
  });
});
