import { afterEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { decimalStringSchema, instantSchema, tickerSchema } from "@fetha/contracts";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import {
  clockAfterCloseOf,
  seedBackdatedMarket,
  type BackdatedMarket,
} from "@/db/test/backdated-market";
import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { accessLog } from "@/modules/audit/schema";
import { user } from "@/modules/auth/schema";
import { cashDistributions } from "@/modules/market-data/schema";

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

const { GET } = await import("./route");
const { simulateBackdatedAction } = await import("@/modules/portfolio");
const { PortfolioRepository } = await import("@/modules/portfolio/portfolio-repository");
const { PortfoliosRepository } = await import("@/modules/portfolio/portfolios-repository");
const { loadPortfolio } = await import("@/modules/portfolio/portfolio-service");

const createdEmails: string[] = [];
const markets: BackdatedMarket[] = [];
const createdIsins: string[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) await deleteTestUser(db, email);
  for (const market of markets.splice(0)) await market.cleanup();
  const isins = createdIsins.splice(0);
  if (isins.length > 0)
    await db.delete(cashDistributions).where(inArray(cashDistributions.isin, isins));
});

async function signUp(label: string): Promise<CurrentUser> {
  const email = `fetha-equity-curve-${label}-${crypto.randomUUID()}@example.com`;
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

function get(portfolioId: string, headers: Record<string, string> = {}): Promise<Response> {
  return GET(
    new Request(`http://localhost/api/portfolios/${portfolioId}/equity-curve`, { headers }),
    { params: Promise.resolve({ id: portfolioId }) },
  );
}

async function seed(): Promise<BackdatedMarket> {
  const market = await seedBackdatedMarket(getDb(), {
    start: "1989-03-01",
    closes: ["30", "31", "29.5", "32", "33", "34", "35", "36", "37", "38"],
    ibov: [
      "120000",
      "121000",
      "122000",
      "119000",
      "118000",
      "118000",
      "118000",
      "118000",
      "118000",
      "118000",
    ],
    cdi: "0.1065",
  });
  markets.push(market);
  clockAfterCloseOf(market.sessions.at(-1) ?? "");
  return market;
}

const session = (market: BackdatedMarket, index: number) => market.sessions[index] ?? "";

interface SeededDistribution {
  kind: "dividend" | "jcp";
  amountPerShare: string;
  comIndex: number;
  // A session index, or a date of its own.
  paidOn: number | string;
}

async function insertDistributions(
  market: BackdatedMarket,
  distributions: readonly SeededDistribution[],
) {
  const rows = distributions.map(({ kind, amountPerShare, comIndex, paidOn }, index) => ({
    ticker: market.underlying,
    isin: `TEST${crypto.randomUUID().replaceAll("-", "").slice(0, 7)}${String(index)}`,
    kind,
    amountPerShare,
    lastComSession: session(market, comIndex),
    paymentDate: typeof paidOn === "number" ? session(market, paidOn) : paidOn,
    approvedOn: session(market, 0),
  }));
  createdIsins.push(...rows.map((row) => row.isin));
  await getDb().insert(cashDistributions).values(rows);
}

describe("GET /api/portfolios/[id]/equity-curve (docs/adr/0092 'The equity curve')", () => {
  it("matches a hand-computed buy-then-sell to the centavo on every session, with both benchmarks", async () => {
    const market = await seed();
    const owner = await signUp("fixture");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    expect(
      (
        await simulateBackdatedAction({
          legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
          entrySession: session(market, 1),
          exitSession: session(market, 3),
          target: { kind: "existing", portfolioId: paper.id },
        })
      ).status,
    ).toBe("ok");

    const response = await get(paper.id);
    expect(response.status).toBe(200);
    // R$ 100.000,00 to start. Buy 100 at the 31,00 close plus 0,03% (R$ 0,93): cash 96.899,07.
    // Marks: 100 × 31,00, then 100 × 29,50. Sell 100 at the 32,00 close less R$ 0,96: all cash.
    // The curve stops at the exit, the last closing fill.
    expect(await response.json()).toEqual({
      status: "ok",
      curve: {
        points: [
          {
            session: session(market, 1),
            equity: 9_999_907,
            cash: 9_689_907,
            pnl: -93,
            drawdown: "0.000000",
          },
          {
            session: session(market, 2),
            equity: 9_984_907,
            cash: 9_689_907,
            pnl: -15_093,
            drawdown: "0.001500",
          },
          {
            session: session(market, 3),
            equity: 10_009_811,
            cash: 10_009_811,
            pnl: 9_811,
            drawdown: "0.000000",
          },
        ],
        // IBOV11 121.000 → 122.000 → 119.000; CDI 10,65% a.a. as 1,1065^(1/252) per session.
        benchmarks: {
          ibov: [9_999_907, 10_082_551, 9_834_619],
          cdi: [9_999_907, 10_003_924, 10_007_942],
        },
        splitWarnings: [],
        pendingSettlement: [],
      },
    });
    const reads = await getDb()
      .select({ event: accessLog.event })
      .from(accessLog)
      .where(and(eq(accessLog.userId, owner.id), eq(accessLog.event, "portfolio_read")));
    expect(reads.length).toBeGreaterThan(0);
  });

  it("keeps an open operation marked through the latest closed session", async () => {
    const market = await seed();
    const owner = await signUp("open");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 6),
      target: { kind: "existing", portfolioId: paper.id },
    });
    const body = (await (await get(paper.id)).json()) as {
      curve: { points: { session: string; equity: number }[] };
    };
    // R$ 96.498,95 in cash after 100 × 35,00 + R$ 1,05; then marked at 36, 37 and 38.
    expect(body.curve.points).toEqual([
      expect.objectContaining({ session: session(market, 6), equity: 9_999_895 }),
      expect.objectContaining({ session: session(market, 7), equity: 10_009_895 }),
      expect.objectContaining({ session: session(market, 8), equity: 10_019_895 }),
      expect.objectContaining({ session: session(market, 9), equity: 10_029_895 }),
    ]);
  });

  it("credits a dividend and a JCP on their payment sessions and ends on loadPortfolio's cash (docs/adr/0091)", async () => {
    const market = await seed();
    const owner = await signUp("proventos");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    for (const entrySession of [session(market, 1), session(market, 6)]) {
      await simulateBackdatedAction({
        legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
        entrySession,
        target: { kind: "existing", portfolioId: paper.id },
      });
    }
    await insertDistributions(market, [
      { kind: "dividend", amountPerShare: "0.50", comIndex: 2, paidOn: 4 },
      { kind: "jcp", amountPerShare: "0.30", comIndex: 5, paidOn: 7 },
      { kind: "dividend", amountPerShare: "9.00", comIndex: 8, paidOn: "2099-01-04" },
    ]);

    const body = (await (await get(paper.id)).json()) as {
      curve: { points: { session: string; cash: number; equity: number }[] };
    };
    const cashOn = new Map(body.curve.points.map((point) => [point.session, point.cash]));
    // Buy 100 at 31,00 + R$ 0,93 → 9.689.907; the dividend (100 × 0,50 = 5.000) lands on its
    // payment session, not before. Buy 100 at 35,00 + R$ 1,05 after the JCP's "com" session →
    // 9.344.802; the JCP is paid on the 100 held then: 3.000 − 450 withheld = 2.550.
    expect([3, 4, 6, 7, 9].map((index) => cashOn.get(session(market, index)))).toEqual([
      9_689_907, 9_694_907, 9_344_802, 9_347_352, 9_347_352,
    ]);
    const last = body.curve.points.at(-1);
    expect(last?.session).toBe(session(market, 9));
    const carteira = await loadPortfolio(
      getDb(),
      owner,
      paper,
      instantSchema.parse(new Date().toISOString()),
    );
    expect(last?.cash).toBe(carteira.cash);
  });

  // 1989-03-11 is the Saturday between the sessions at index 7 and 8.
  it.each([
    ["on the payment session", 2, 6, 6, 5_000],
    ["on the next session when paid on a day without one", 2, "1989-03-11", 8, 5_000],
    ["on the last fill while the payment is still to come", 2, "2099-01-04", 3, 0],
    ["on the last fill when the com session is after the sale", 4, 6, 3, 0],
    ["on the last fill when bought after the com session", 0, 6, 3, 0],
  ])(
    "ends a closed portfolio's curve %s (#570)",
    async (_case, comIndex, paidOn, lastIndex, credit) => {
      const market = await seed();
      const owner = await signUp("late-distribution");
      currentUser = owner;
      const paper = await paperPortfolio(getDb(), owner);
      await simulateBackdatedAction({
        legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
        entrySession: session(market, 1),
        exitSession: session(market, 3),
        target: { kind: "existing", portfolioId: paper.id },
      });
      await insertDistributions(market, [
        { kind: "dividend", amountPerShare: "0.50", comIndex, paidOn },
      ]);

      const body = (await (await get(paper.id)).json()) as {
        curve: { points: { session: string; cash: number; equity: number }[] };
      };
      // 10.009.811 in cash after the round trip, plus 100 × 0,50 when the dividend is paid.
      const cash = 10_009_811 + credit;
      const last = body.curve.points.at(-1);
      expect(last).toMatchObject({ session: session(market, lastIndex), cash, equity: cash });
      const carteira = await loadPortfolio(
        getDb(),
        owner,
        paper,
        instantSchema.parse(new Date().toISOString()),
      );
      expect(last?.cash).toBe(carteira.cash);
    },
  );

  it("reaches a late payment only once its session closes (#570)", async () => {
    const market = await seed();
    const owner = await signUp("late-distribution-boundary");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 1),
      exitSession: session(market, 3),
      target: { kind: "existing", portfolioId: paper.id },
    });
    await insertDistributions(market, [
      { kind: "dividend", amountPerShare: "0.50", comIndex: 2, paidOn: 7 },
    ]);
    const lastPointAfterCloseOf = async (index: number) => {
      clockAfterCloseOf(session(market, index));
      const body = (await (await get(paper.id)).json()) as {
        curve: { points: { session: string; cash: number }[] };
      };
      return body.curve.points.at(-1);
    };

    expect(await lastPointAfterCloseOf(6)).toMatchObject({
      session: session(market, 3),
      cash: 10_009_811,
    });
    expect(await lastPointAfterCloseOf(7)).toMatchObject({
      session: session(market, 7),
      cash: 10_009_811 + 5_000,
    });
  });

  async function withFraction(
    closes: (string | null)[],
    quantity: number,
    factor: string,
    label: string,
    distributions: readonly SeededDistribution[] = [],
  ) {
    const market = await seedBackdatedMarket(getDb(), {
      start: "1989-03-01",
      closes,
      factors: [{ exIndex: 3, factor }],
    });
    markets.push(market);
    clockAfterCloseOf(market.sessions.at(-1) ?? "");
    if (distributions.length > 0) await insertDistributions(market, distributions);
    const owner = await signUp(label);
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await new PortfolioRepository(getDb(), owner, paper).insertFills([
      {
        ticker: market.underlying,
        assetClass: "stock",
        side: "buy",
        quantity,
        price: decimalStringSchema.parse("31"),
        session: session(market, 1),
        costsCentavos: 0,
        expiry: null,
        source: "paper",
        importKey: null,
      },
    ]);
    const body = (await (await get(paper.id)).json()) as {
      curve: { points: { session: string; cash: number }[] };
    };
    const carteira = await loadPortfolio(
      getDb(),
      owner,
      paper,
      instantSchema.parse(new Date().toISOString()),
    );
    return { market, points: body.curve.points, carteira };
  }

  const FRACTION_CLOSES = ["30", "31", "29.5", "32", "33", "34"];

  it("ends on loadPortfolio's cash with a fraction credited (#567)", async () => {
    // 50 / 0.97087379 = 51.5: half a share at the ex-date's 32,00.
    const { points, carteira } = await withFraction(FRACTION_CLOSES, 50, "0.97087379", "fraction");
    expect(carteira.cash).toBe(10_000_000 - 155_000 + 1_600);
    expect(points.at(-1)?.cash).toBe(carteira.cash);
  });

  it.each([
    ["the ex-date's close", FRACTION_CLOSES, 3, 1_600],
    ["the next close", ["30", "31", "29.5", null, "33", "34"], 4, 1_650],
    ["no close yet", ["30", "31", "29.5", null, null, null], 5, 0],
  ])(
    "reaches %s when a grouping dissolves the only holding (#567)",
    async (_case, closes, lastIndex, credit) => {
      const { market, points, carteira } = await withFraction(closes, 1, "2", "dissolved");
      expect(points.at(-1)).toMatchObject({
        session: session(market, lastIndex),
        cash: 10_000_000 - 3_100 + credit,
      });
      expect(points.at(-1)?.cash).toBe(carteira.cash);
    },
  );

  it("reaches a distribution paid after a late fraction credit (#570)", async () => {
    const { market, points, carteira } = await withFraction(
      [...FRACTION_CLOSES, "35"],
      1,
      "2",
      "fraction-then-distribution",
      [{ kind: "dividend", amountPerShare: "0.50", comIndex: 2, paidOn: 5 }],
    );
    // The half share at 32,00 on session 3, then 1 × 0,50 on session 5.
    expect(points.at(-1)).toMatchObject({
      session: session(market, 5),
      cash: 10_000_000 - 3_100 + 1_600 + 50,
    });
    expect(points.at(-1)?.cash).toBe(carteira.cash);
  });

  it("reaches a fraction priced after a late distribution (#570)", async () => {
    const { market, points, carteira } = await withFraction(
      ["30", "31", "29.5", null, null, "34", "35"],
      1,
      "2",
      "distribution-then-fraction",
      [{ kind: "dividend", amountPerShare: "0.50", comIndex: 2, paidOn: 4 }],
    );
    // 1 × 0,50 on session 4, then the half share at 34,00 on session 5.
    expect(points.at(-1)).toMatchObject({
      session: session(market, 5),
      cash: 10_000_000 - 3_100 + 50 + 1_700,
    });
    expect(points.at(-1)?.cash).toBe(carteira.cash);
  });

  it("is not found for another user's portfolio or the real one, and unauthenticated without a session (isolation)", async () => {
    await seed();
    const owner = await signUp("owner");
    const intruder = await signUp("intruder");
    const paper = await paperPortfolio(getDb(), owner);

    currentUser = intruder;
    const intruderResponse = await get(paper.id);
    expect(intruderResponse.status).toBe(404);
    expect(await intruderResponse.json()).toEqual({ status: "not_found" });
    expect((await get((await realPortfolio(getDb(), intruder)).id)).status).toBe(404);
    expect(
      await getDb()
        .select({ event: accessLog.event })
        .from(accessLog)
        .where(eq(accessLog.userId, intruder.id)),
    ).toEqual([]);

    currentUser = null;
    expect((await get(paper.id)).status).toBe(401);

    currentUser = owner;
    expect((await get(paper.id, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    const empty = await get(paper.id);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ status: "ok", curve: { points: [] } });
  });

  it("stays readable once the paper portfolio is archived", async () => {
    const market = await seed();
    const owner = await signUp("archived");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 6),
      target: { kind: "existing", portfolioId: paper.id },
    });
    await new PortfoliosRepository(getDb(), owner).archive(paper);
    const response = await get(paper.id);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      curve: { points: { session: string }[] };
    };
    expect(body.status).toBe("ok");
    expect(body.curve.points[0]?.session).toBe(session(market, 6));
  });

  it("refuses a curve over more than 20 underlyings as too large before loading any market data", async () => {
    const market = await seed();
    const owner = await signUp("too-large");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await new PortfolioRepository(getDb(), owner, paper).insertFills(
      Array.from({ length: 21 }, (_, index) => ({
        ticker: tickerSchema.parse(`WZZ${String.fromCharCode(65 + index)}3`),
        assetClass: "stock" as const,
        side: "buy" as const,
        quantity: 100,
        price: decimalStringSchema.parse("10"),
        session: session(market, 2),
        costsCentavos: 0,
        expiry: null,
        source: "paper" as const,
        importKey: null,
      })),
    );
    const response = await get(paper.id);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ status: "too_large" });
  });

  it("rate limits after 10 reads in a minute", async () => {
    const owner = await signUp("rate");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    for (let call = 0; call < 10; call += 1) expect((await get(paper.id)).status).toBe(200);
    expect((await get(paper.id)).status).toBe(429);
  });
});
