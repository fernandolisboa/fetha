import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
  type Instant,
} from "@fetha/contracts";
import { sheetOfMovements } from "@/db/test/b3-sheet";
import { paperPortfolio, realLedger, realPortfolio, settlementBasisOf } from "@/db/test/portfolio";
import type { CurrentUser } from "@/modules/auth";
import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertCorporateActionFactor } from "@/modules/market-data/repositories/corporate-action-repository";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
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
    forCurrentUser: <T extends UserScopedRepository>(
      db: Database,
      Repository: new (db: Database, user: CurrentUser) => T,
    ): Promise<T> => {
      if (!currentUser) {
        return Promise.reject(new actual.UnauthenticatedError());
      }
      return Promise.resolve(new Repository(db, currentUser));
    },
    requireUser: (): Promise<CurrentUser> => {
      if (!currentUser) {
        return Promise.reject(new actual.UnauthenticatedError());
      }
      return Promise.resolve(currentUser);
    },
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

async function realId(): Promise<string> {
  if (!currentUser) throw new Error("test setup: no session");
  return (await realPortfolio(getDb(), currentUser)).id;
}

const { recordFillAction, groupFillsAction, confirmSettlementAction } =
  await import("./portfolio-actions");
const { importCashEntriesAction } = await import("./cash-entries-actions");
const { loadPortfolio } = await import("./portfolio-service");
const { operationLegViews } = await import("./operation-legs");
const { PortfolioRepository } = await import("./portfolio-repository");

const createdEmails: string[] = [];
const seededUnderlyings: string[] = [];
const seededSessions: string[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  for (const underlying of seededUnderlyings.splice(0)) {
    await db.delete(candles).where(eq(candles.ticker, underlying));
    const series = await db
      .select({ ticker: optionSeries.ticker })
      .from(optionSeries)
      .where(eq(optionSeries.underlying, underlying));
    if (series.length > 0) {
      await db.delete(optionDailyPrices).where(
        inArray(
          optionDailyPrices.ticker,
          series.map((row) => row.ticker),
        ),
      );
    }
    await db.delete(optionSeries).where(eq(optionSeries.underlying, underlying));
    await db.delete(corporateActionFactors).where(eq(corporateActionFactors.ticker, underlying));
  }
  const dates = seededSessions.splice(0);
  if (dates.length > 0) {
    await db.delete(tradingSessions).where(inArray(tradingSessions.date, dates));
  }
});

async function signIn(label: string): Promise<CurrentUser> {
  const email = `fetha-corporate-action-split-${label}-${crypto.randomUUID()}@example.com`;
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
  if (!row) {
    throw new Error("failed to insert test user");
  }
  currentUser = row;
  return currentUser;
}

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

function closeOf(session: string): Instant {
  return instantSchema.parse(`${session}T20:00:00.000Z`);
}

function newUnderlying(): string {
  return tickerSchema.parse(`Z${crypto.randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase()}3`);
}

interface StockMarket {
  underlying: string;
  sessions: string[];
}

async function seedStockMarket(close = "30.000000"): Promise<StockMarket> {
  const db = getDb();
  const underlying = newUnderlying();
  seededUnderlyings.push(underlying);
  const sessions = businessDays("1998-03-02", 10);
  await db
    .insert(tradingSessions)
    .values(
      sessions.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    )
    .onConflictDoNothing();
  seededSessions.push(...sessions);

  for (const session of sessions) {
    await upsertDailyCandles(db, session, new Date(closeOf(session)), [
      cotahistStockRowSchema.parse({
        kind: "stock",
        session,
        ticker: underlying,
        open: close,
        high: close,
        low: close,
        average: close,
        close,
        trades: 100,
        tradedQuantity: 10000,
      }),
    ]);
  }
  return { underlying, sessions };
}

interface OptionMarket extends StockMarket {
  call: string;
  expiry: string;
}

// A past cycle so settlement reads as already expired by "now"; the underlying closes at 35,
// 3 above the 32 strike, so the call stays in the money regardless of the split under test.
async function seedOptionMarket(): Promise<OptionMarket> {
  const { underlying, sessions } = await seedStockMarket();
  const db = getDb();
  const expiry = sessions[7] ?? "";
  await upsertDailyCandles(db, expiry, new Date(closeOf(expiry)), [
    cotahistStockRowSchema.parse({
      kind: "stock",
      session: expiry,
      ticker: underlying,
      open: "35.000000",
      high: "35.000000",
      low: "35.000000",
      average: "35.000000",
      close: "35.000000",
      trades: 100,
      tradedQuantity: 10000,
    }),
  ]);

  const call = `${underlying.slice(0, 4)}C320`;
  await db.insert(optionSeries).values({
    isin: `ISIN-${call}`,
    ticker: call,
    underlying,
    right: "call",
    strike: "32.00000000",
    expiry,
    style: "european",
    asOf: new Date(`${sessions[0] ?? ""}T13:00:00.000Z`),
  });
  await ensureMonthlyPartition(db, "option_daily_prices", sessions[2] ?? "");
  await db.insert(optionDailyPrices).values({
    ticker: call,
    session: sessions[2] ?? "",
    asOf: new Date(closeOf(sessions[2] ?? "")),
    right: "call",
    strike: "32.00000000",
    expiry,
    average: "1.500000",
    close: "1.500000",
    trades: 10,
    tradedQuantity: 1000,
  });
  return { underlying, call, sessions, expiry };
}

async function recordSplit(underlying: string, exDate: string, factor: string): Promise<void> {
  await upsertCorporateActionFactor(getDb(), {
    ticker: tickerSchema.parse(underlying),
    exDate: exDate,
    asOf: new Date(`${exDate}T13:00:00.000Z`),
    factor: decimalStringSchema.parse(factor),
  });
}

describe("real positions follow a split as the broker records it (#271)", () => {
  it("(a) pre-split fills only: the settlement proposal shows the post-split share count", async () => {
    const market = await seedOptionMarket();
    const owner = await signIn("pre-split-settlement");
    const tradeDay = market.sessions[2] ?? "";

    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "100",
      price: "30,00",
      session: tradeDay,
      costs: "0,00",
    });
    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.call,
      side: "sell",
      quantity: "100",
      price: "1,50",
      session: tradeDay,
      costs: "0,00",
    });
    // A 2-for-1 split (factor 0.5) ex-dated between the trade and the expiry.
    await recordSplit(market.underlying, market.sessions[4] ?? "", "0.5");

    const fills = await (await realLedger(getDb(), owner)).listFills();
    const stock = fills.find((fill) => fill.ticker === market.underlying);
    const call = fills.find((fill) => fill.ticker === market.call);
    if (!stock || !call) throw new Error("fills not recorded");
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: [stock.id, call.id],
        operationId: null,
      }),
    ).toEqual({
      status: "ok",
    });

    const afterExpiry = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(market.sessions[8] ?? ""),
    );
    const [pending] = afterExpiry.pendingSettlements;
    if (!pending?.proposal) throw new Error("expected a settlement proposal");
    const callSettlement = pending.proposal.legs.find((leg) => leg.leg.ticker === market.call);
    expect(callSettlement?.outcome).toBe("assigned");
    expect(callSettlement?.fills[0]?.quantity).toBe(200);
  });

  it("(b) a pre-split buy plus a post-split buy in one operation combine into the correct position", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("mixed-split");

    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "50",
      price: "20,00",
      session: market.sessions[0] ?? "",
      costs: "0,00",
    });
    // Broker-recorded post-split basis: 100 shares at the halved price.
    await recordSplit(market.underlying, market.sessions[2] ?? "", "0.5");
    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "100",
      price: "10,00",
      session: market.sessions[4] ?? "",
      costs: "0,00",
    });

    const fills = await (await realLedger(getDb(), owner)).listFills();
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: fills.map((fill) => fill.id),
        operationId: null,
      }),
    ).toEqual({ status: "ok" });

    const loaded = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(market.sessions[6] ?? ""),
    );
    const operationValuation = loaded.operations[0]?.valuation;
    if (!operationValuation) throw new Error("expected an operation valuation");
    expect(operationValuation.pricing.legs[0]?.leg.quantity).toBe(200);
  });

  it("(c) a hand-entered post-split position only is not double-rebased", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("post-split-only");
    // The split predates every fill of this position: the broker already shows 200 shares.
    await recordSplit(market.underlying, market.sessions[0] ?? "", "0.5");
    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "200",
      price: "10,00",
      session: market.sessions[2] ?? "",
      costs: "0,00",
    });

    const fills = await (await realLedger(getDb(), owner)).listFills();
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: fills.map((fill) => fill.id),
        operationId: null,
      }),
    ).toEqual({ status: "ok" });

    const loaded = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(market.sessions[6] ?? ""),
    );
    const operationValuation = loaded.operations[0]?.valuation;
    if (!operationValuation) throw new Error("expected an operation valuation");
    expect(operationValuation.pricing.legs[0]?.leg.quantity).toBe(200);
  });

  it("(e) an expired-worthless leg across a split: the dialog shows, the action checks and the ledger stores one count (#282)", async () => {
    const market = await seedOptionMarket();
    const owner = await signIn("worthless-across-split");
    const tradeDay = market.sessions[2] ?? "";
    // A put struck at 32 against a 35 close at expiry: out of the money, so the engine proposes
    // expired_worthless and has no delivery fill to size the closing fill on.
    const put = `${market.underlying.slice(0, 4)}P320`;
    await getDb()
      .insert(optionSeries)
      .values({
        isin: `ISIN-${put}`,
        ticker: put,
        underlying: market.underlying,
        right: "put",
        strike: "32.00000000",
        expiry: market.expiry,
        style: "european",
        asOf: new Date(`${market.sessions[0] ?? ""}T13:00:00.000Z`),
      });
    await recordFillAction({
      portfolioId: await realId(),
      ticker: put,
      side: "buy",
      quantity: "100",
      price: "0,50",
      session: tradeDay,
      costs: "0,00",
    });
    await recordSplit(market.underlying, market.sessions[4] ?? "", "0.5");

    const fills = await (await realLedger(getDb(), owner)).listFills();
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: fills.map((fill) => fill.id),
        operationId: null,
      }),
    ).toEqual({
      status: "ok",
    });

    const afterExpiry = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(market.sessions[8] ?? ""),
    );
    const [pending] = afterExpiry.pendingSettlements;
    if (!pending?.proposal) throw new Error("expected a settlement proposal");
    expect(pending.proposal.legs[0]?.outcome).toBe("expired_worthless");
    expect(pending.closingQuantities).toEqual({ [put]: 200 });

    const choice = {
      ticker: put,
      outcome: "expired_worthless" as const,
      price: "0",
      costs: "0,00",
      cashSettlementValue: null,
    };
    expect(
      await confirmSettlementAction({
        portfolioId: await realId(),
        operationId: pending.operation.id,
        basis: await settlementBasisOf(getDb(), currentUser, pending.operation.id),
        choices: [{ ...choice, quantity: 100 }],
      }),
    ).toEqual({ status: "error", error: "conflict" });
    expect(
      await confirmSettlementAction({
        portfolioId: await realId(),
        operationId: pending.operation.id,
        basis: await settlementBasisOf(getDb(), currentUser, pending.operation.id),
        choices: [{ ...choice, quantity: 200 }],
      }),
    ).toEqual({ status: "ok" });

    const closing = (await (await realLedger(getDb(), owner)).listFills()).find(
      (fill) => fill.ticker === put && fill.side === "sell",
    );
    expect(closing?.quantity).toBe(200);
    const settled = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(market.sessions[9] ?? ""),
    );
    expect(settled.positions.map((row) => row.holding.ticker)).not.toContain(put);
  });

  it("(f) a factor that pushes the closing count out of bounds leaves nothing to confirm (#282)", async () => {
    const market = await seedOptionMarket();
    const owner = await signIn("out-of-bounds-factor");
    const put = `${market.underlying.slice(0, 4)}P320`;
    await getDb()
      .insert(optionSeries)
      .values({
        isin: `ISIN-${put}`,
        ticker: put,
        underlying: market.underlying,
        right: "put",
        strike: "32.00000000",
        expiry: market.expiry,
        style: "european",
        asOf: new Date(`${market.sessions[0] ?? ""}T13:00:00.000Z`),
      });
    await recordFillAction({
      portfolioId: await realId(),
      ticker: put,
      side: "buy",
      quantity: "100",
      price: "0,50",
      session: market.sessions[2] ?? "",
      costs: "0,00",
    });
    // 100 ÷ 0.00001 = 10,000,000 contracts, past `Quantity`'s bound: corrupt data, not a count.
    await recordSplit(market.underlying, market.sessions[4] ?? "", "0.00001");
    const fills = await (await realLedger(getDb(), owner)).listFills();
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: fills.map((fill) => fill.id),
        operationId: null,
      }),
    ).toEqual({ status: "ok" });

    const afterExpiry = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(market.sessions[8] ?? ""),
    );
    const [pending] = afterExpiry.pendingSettlements;
    expect(pending?.proposal).not.toBeNull();
    expect(pending?.closingQuantities).toBeNull();
    expect(
      await confirmSettlementAction({
        portfolioId: await realId(),
        operationId: pending?.operation.id,
        basis: await settlementBasisOf(getDb(), currentUser, pending?.operation.id ?? ""),
        choices: [
          {
            ticker: put,
            outcome: "expired_worthless",
            price: "0",
            costs: "0,00",
            quantity: 100,
            cashSettlementValue: null,
          },
        ],
      }),
    ).toEqual({ status: "error", error: "no_proposal" });
  });

  it("(d) a 1-for-7 reverse split rebases exactly, not refused by decimal.js rounding (review round 2 item 1)", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("one-for-seven-split");

    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "700",
      price: "10,00",
      session: market.sessions[0] ?? "",
      costs: "0,00",
    });
    // A 1-for-7 reverse split (factor 7): 1/7 is a non-terminating decimal, so inverting the
    // factor before dividing (review round 2's blocking finding) lands on 700.00000000000000001
    // instead of exactly 700 and wrongly refuses the whole group.
    await recordSplit(market.underlying, market.sessions[2] ?? "", "7");
    // Broker-recorded post-split basis: 100 shares, equivalent to the first fill's 700 pre-split.
    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "100",
      price: "70,00",
      session: market.sessions[4] ?? "",
      costs: "0,00",
    });

    const fills = await (await realLedger(getDb(), owner)).listFills();
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: fills.map((fill) => fill.id),
        operationId: null,
      }),
    ).toEqual({ status: "ok" });

    const loaded = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(market.sessions[6] ?? ""),
    );
    const operationValuation = loaded.operations[0]?.valuation;
    if (!operationValuation) throw new Error("expected an operation valuation");
    expect(operationValuation.pricing.legs[0]?.leg.quantity).toBe(200);
  });
});

describe("legs on today's basis after a split stored at 8 decimals (#505)", () => {
  async function groupAll(owner: CurrentUser) {
    const fills = await (await realLedger(getDb(), owner)).listFills();
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: fills.map((fill) => fill.id),
        operationId: null,
      }),
    ).toEqual({ status: "ok" });
  }

  async function rowAt(owner: CurrentUser, session: string) {
    const model = await loadPortfolio(
      getDb(),
      owner,
      await realPortfolio(getDb(), owner),
      closeOf(session),
    );
    const [row] = model.operations;
    if (!row) throw new Error("expected an operation");
    return row;
  }

  const shown = (legs: readonly { quantity: number; entryPrice: string }[]) =>
    legs.map(({ quantity, entryPrice }) => [quantity, Number(entryPrice)]);

  it("gives the list and the page 300 at 10 for 100 bought at 30", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("three-for-one-legs");
    await recordFillAction({
      portfolioId: await realId(),
      ticker: market.underlying,
      side: "buy",
      quantity: "100",
      price: "30,00",
      session: market.sessions[2] ?? "",
      costs: "0,00",
    });
    await recordSplit(market.underlying, market.sessions[4] ?? "", "0.33333333");
    await groupAll(owner);

    const row = await rowAt(owner, market.sessions[6] ?? "");

    expect(shown(row.state?.legs ?? [])).toEqual([[300, 10]]);
    expect(shown(operationLegViews(row))).toEqual([[300, 10]]);
  });

  it("does the same for an operation awaiting settlement, which has no valuation", async () => {
    const market = await seedOptionMarket();
    const owner = await signIn("three-for-one-pending");
    for (const [ticker, side, price] of [
      [market.underlying, "buy", "30,00"],
      [market.call, "sell", "1,50"],
    ] as const) {
      await recordFillAction({
        portfolioId: await realId(),
        ticker,
        side,
        quantity: "100",
        price,
        session: market.sessions[2] ?? "",
        costs: "0,00",
      });
    }
    await recordSplit(market.underlying, market.sessions[4] ?? "", "0.33333333");
    await groupAll(owner);

    const row = await rowAt(owner, market.sessions[8] ?? "");

    expect(row).toMatchObject({ pendingSettlement: true, valuation: null });
    expect(row.state?.legs.map((leg) => leg.quantity)).toEqual([300, 300]);
    expect(operationLegViews(row).map((leg) => leg.quantity)).toEqual([300, 300]);
  });
});

describe("a split or bonus applies to the holding (#564)", () => {
  async function record(
    ticker: string,
    side: "buy" | "sell",
    quantity: string,
    price: string,
    session: string,
  ) {
    await recordFillAction({
      portfolioId: await realId(),
      ticker,
      side,
      quantity,
      price,
      session,
      costs: "0,00",
    });
  }

  async function load(owner: CurrentUser, session: string) {
    const db = getDb();
    return loadPortfolio(db, owner, await realPortfolio(db, owner), closeOf(session));
  }

  async function fillsOf(owner: CurrentUser) {
    return (await realLedger(getDb(), owner)).listFills();
  }

  async function group(owner: CurrentUser) {
    expect(
      await groupFillsAction({
        portfolioId: await realId(),
        fillIds: (await fillsOf(owner)).map((fill) => fill.id),
        operationId: null,
      }),
    ).toEqual({ status: "ok" });
  }

  it("holds 110 after a 10% bonus on purchases of 45 and 55, with nothing pending", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("bonus-two-purchases");
    await record(market.underlying, "buy", "45", "30,00", market.sessions[0] ?? "");
    await record(market.underlying, "buy", "55", "30,00", market.sessions[1] ?? "");
    await recordSplit(market.underlying, market.sessions[3] ?? "", "0.90909091");

    const model = await load(owner, market.sessions[6] ?? "");

    expect(model.positions.map((row) => row.holding.position.quantity)).toEqual([110]);
    expect(model.valuation).toMatchObject({
      ok: true,
      value: { totals: { equity: model.cash + 330_000 } },
    });
    expect(model.pendingFractions).toEqual([]);
  });

  it("names the fraction of 50 shares until the auction cash is imported", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("bonus-fraction");
    await record(market.underlying, "buy", "50", "30,00", market.sessions[0] ?? "");
    await recordSplit(market.underlying, market.sessions[3] ?? "", "0.97087379");

    const before = await load(owner, market.sessions[6] ?? "");
    expect(before.positions.map((row) => row.holding.position.quantity)).toEqual([51]);
    expect(before.pendingFractions).toEqual([
      { ticker: market.underlying, exDate: market.sessions[3], fraction: "0.5" },
    ]);

    const [year, month, day] = (market.sessions[5] ?? "").split("-");
    const form = new FormData();
    form.set(
      "file",
      sheetOfMovements(`${String(day)}/${String(month)}/${String(year)}`, market.underlying),
    );
    expect(await importCashEntriesAction(form)).toMatchObject({
      status: "ok",
      inserted: 1,
      skipped: { debit: 0, unsupported_movement: 1 },
    });
    expect(await importCashEntriesAction(form)).toMatchObject({
      status: "ok",
      inserted: 0,
      alreadyImported: 1,
    });

    const after = await load(owner, market.sessions[6] ?? "");
    expect(after.pendingFractions).toEqual([]);
    expect(after.cash).toBe(before.cash + 1525);
    expect(after.distributions).toMatchObject([{ kind: "fraction", amountCentavos: 1525 }]);
  });

  it("credits a paper portfolio the fraction at the ex-date's close, and nobody else (#567)", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("paper-fraction");
    const db = getDb();
    const paper = await paperPortfolio(db, owner);
    await new PortfolioRepository(db, owner, paper).insertFills([
      {
        ticker: tickerSchema.parse(market.underlying),
        assetClass: "stock",
        side: "buy",
        quantity: 50,
        price: decimalStringSchema.parse("30"),
        session: sessionDateSchema.parse(market.sessions[0]),
        costsCentavos: 0,
        expiry: null,
        source: "paper",
        importKey: null,
      },
    ]);
    const exDate = market.sessions[3] ?? "";
    await recordSplit(market.underlying, exDate, "0.97087379");

    const beforeClose = await loadPortfolio(
      db,
      owner,
      paper,
      instantSchema.parse(`${exDate}T15:00:00.000Z`),
    );
    expect(beforeClose.pendingFractions).toEqual([
      { ticker: market.underlying, exDate, fraction: "0.5" },
    ]);
    expect(beforeClose.distributions).toEqual([]);

    const after = await loadPortfolio(db, owner, paper, closeOf(exDate));
    expect(after.cash).toBe(beforeClose.cash + 1500);
    expect(after.pendingFractions).toEqual([]);
    expect(after.distributions).toEqual([
      { ticker: market.underlying, kind: "fraction", creditedOn: exDate, amountCentavos: 1500 },
    ]);

    const other = await signIn("paper-fraction-other");
    const seen = await loadPortfolio(db, other, paper, closeOf(exDate));
    expect(seen.distributions).toEqual([]);
    expect(seen.fills).toEqual([]);
  });

  it("shows nothing of another user's fraction", async () => {
    const market = await seedStockMarket();
    await signIn("fraction-owner");
    await record(market.underlying, "buy", "50", "30,00", market.sessions[0] ?? "");
    await recordSplit(market.underlying, market.sessions[3] ?? "", "0.97087379");

    const other = await signIn("fraction-other");

    expect((await load(other, market.sessions[6] ?? "")).pendingFractions).toEqual([]);
  });

  it("leaves a user's fraction and cash alone when another imports the auction credit", async () => {
    const market = await seedStockMarket();
    const first = await signIn("auction-a");
    await record(market.underlying, "buy", "50", "30,00", market.sessions[0] ?? "");
    await recordSplit(market.underlying, market.sessions[3] ?? "", "0.97087379");
    const before = await load(first, market.sessions[6] ?? "");

    const second = await signIn("auction-b");
    await record(market.underlying, "buy", "50", "30,00", market.sessions[0] ?? "");
    const [year, month, day] = (market.sessions[5] ?? "").split("-");
    const form = new FormData();
    form.set(
      "file",
      sheetOfMovements(`${String(day)}/${String(month)}/${String(year)}`, market.underlying),
    );
    expect(await importCashEntriesAction(form)).toMatchObject({ status: "ok", inserted: 1 });
    expect((await load(second, market.sessions[6] ?? "")).pendingFractions).toEqual([]);

    const after = await load(first, market.sessions[6] ?? "");
    expect(after.pendingFractions).toEqual(before.pendingFractions);
    expect(after.pendingFractions).toHaveLength(1);
    expect(after.cash).toBe(before.cash);
    expect(after.distributions).toEqual([]);
  });

  it("keeps an operation open with 200 after a 3:1 split and a sale of 100", async () => {
    const market = await seedStockMarket();
    const owner = await signIn("partial-sale");
    await record(market.underlying, "buy", "100", "30,00", market.sessions[0] ?? "");
    await recordSplit(market.underlying, market.sessions[2] ?? "", "0.33333333");
    await record(market.underlying, "sell", "100", "11,00", market.sessions[4] ?? "");
    await group(owner);

    const [row] = (await load(owner, market.sessions[6] ?? "")).operations;

    expect(row?.operation.status).toBe("open");
    expect(row?.state?.legs.map((leg) => leg.quantity)).toEqual([200]);
    expect(row?.valuation?.pricing.legs.map((leg) => leg.leg.quantity)).toEqual([200]);
  });

  it("settles a covered call across a bonus at the counts held today", async () => {
    const market = await seedOptionMarket();
    const owner = await signIn("settle-across-bonus");
    await record(market.underlying, "buy", "100", "30,00", market.sessions[2] ?? "");
    await record(market.call, "sell", "100", "1,50", market.sessions[2] ?? "");
    await recordSplit(market.underlying, market.sessions[4] ?? "", "0.90909091");
    await group(owner);

    const [pending] = (await load(owner, market.sessions[8] ?? "")).pendingSettlements;
    expect(pending?.closingQuantities).toEqual({ [market.call]: 110 });
    expect(
      await confirmSettlementAction({
        portfolioId: await realId(),
        operationId: pending?.operation.id,
        basis: await settlementBasisOf(getDb(), currentUser, pending?.operation.id ?? ""),
        choices: [
          {
            ticker: market.call,
            outcome: "assigned",
            price: "32,00",
            costs: "0,00",
            quantity: 110,
            cashSettlementValue: null,
          },
        ],
      }),
    ).toEqual({ status: "ok" });

    const settled = await load(owner, market.sessions[9] ?? "");
    expect(settled.operations[0]?.operation.status).toBe("expired");
    expect(settled.operations[0]?.realized).toMatchObject({ kind: "realized" });
    expect(settled.positions).toEqual([]);
  });
});
