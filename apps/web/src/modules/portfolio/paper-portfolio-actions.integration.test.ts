import { afterEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import {
  afterCloseOf,
  randomUnderlying,
  seedPaperMarket,
  type PaperMarket,
} from "@/db/test/paper-market";
import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { accessLog } from "@/modules/audit/schema";
import { user } from "@/modules/auth/schema";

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
const { getMyPortfolio } = await import("./portfolio-queries");
const { PortfolioRepository } = await import("./portfolio-repository");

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
}

async function seedMarket(): Promise<Market> {
  const underlying = randomUnderlying("Y");
  const call = `${underlying.slice(0, 4)}C320`;
  const market = await seedPaperMarket(getDb(), underlying, () => [
    { ticker: call, strike: "32.00000000", close: "1.500000" },
  ]);
  seededMarkets.push(market);
  return { ...market, call };
}

describe("a paper fill (docs/adr/0083 item 8)", () => {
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
        quantity: 100,
      }),
    ).toEqual({ status: "ok", session: tradeDay, price: "30.000000", costsCentavos: 90 });

    const base = { portfolioId: paper.id, session: tradeDay, costs: "" };
    expect(
      await recordFillAction({
        ...base,
        ticker: market.underlying,
        side: "buy",
        quantity: 100,
        price: "",
      }),
    ).toEqual({ status: "ok" });
    expect(
      await recordFillAction({
        ...base,
        ticker: market.call,
        side: "sell",
        quantity: 100,
        price: "",
      }),
    ).toEqual({ status: "ok" });
    expect(
      await recordFillAction({
        ...base,
        ticker: market.underlying,
        side: "buy",
        quantity: 100,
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
    const fill = { side: "buy", quantity: 100, price: "", costs: "" };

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
        quantity: 100,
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
      }),
    ).toEqual({ status: "error", error: "invalid_input" });
    expect(await new PortfolioRepository(getDb(), owner, paper).listFills()).toEqual([]);
  });
});

describe("Confirmar tudo (docs/adr/0083 item 3)", () => {
  it("settles every expired paper operation as proposed, and is refused on the real portfolio", async () => {
    const market = await seedMarket();
    const tradeDay = market.sessions[2] ?? "";
    afterCloseOf(tradeDay);
    const owner = await signUp("settle-all");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner, "Travas", 5_000_000);
    const base = { portfolioId: paper.id, session: tradeDay, price: "", costs: "" };
    await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: 100 });
    await recordFillAction({ ...base, ticker: market.call, side: "sell", quantity: 100 });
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
    expect(settlement.map(({ ticker, side, quantity }) => ({ ticker, side, quantity }))).toEqual(
      expect.arrayContaining([{ ticker: market.underlying, side: "sell", quantity: 100 }]),
    );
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
    await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: 100 });
    await recordFillAction({ ...base, ticker: market.call, side: "sell", quantity: 100 });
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
      await recordFillAction({ ...base, ticker: market.underlying, side: "buy", quantity: 1 }),
    ).toEqual(notFound);
    expect(
      await paperFillDefaultsAction({
        portfolioId: aPaper.id,
        ticker: market.underlying,
        side: "buy",
        quantity: 1,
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
