import { afterEach, describe, expect, it, vi } from "vitest";
import { decimalStringSchema, quantitySchema, tickerSchema } from "@fetha/contracts";
import { engine } from "@fetha/engine";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import {
  clockAfterCloseOf,
  closeOf,
  openOf,
  seedBackdatedMarket,
  type BackdatedMarket,
  type BackdatedMarketSpec,
} from "@/db/test/backdated-market";
import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";
import { macroPoints } from "@/modules/market-data/schema";
import { buildOperationMarketView } from "@/modules/market-data";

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

const { simulateBackdatedAction } = await import("./paper-backdated-actions");
const { PortfolioRepository } = await import("./portfolio-repository");
const { PortfoliosRepository } = await import("./portfolios-repository");
const { paperFillAt } = await import("./paper-costs");
const { groupFillsAction } = await import("./portfolio-actions");
const { backdatedSessionBounds, paperEntryWindow } = await import("./paper-entry");
const { getMyOperationSummary } = await import("./portfolio-queries");
const { loadPaperEquityCurve } = await import("./paper-equity-curve-request");

const createdEmails: string[] = [];
const markets: BackdatedMarket[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) await deleteTestUser(db, email);
  for (const market of markets.splice(0)) await market.cleanup();
});

async function signUp(label: string): Promise<CurrentUser> {
  const email = `fetha-backdated-${label}-${crypto.randomUUID()}@example.com`;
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

const CLOSES = ["30", "31", "29.5", "32", "33", "34", "35", "36", "37", "38"];

async function seed(spec: Partial<BackdatedMarketSpec> = {}): Promise<BackdatedMarket> {
  const market = await seedBackdatedMarket(getDb(), {
    start: "1989-03-01",
    closes: CLOSES,
    cdi: "0.1065",
    ...spec,
  });
  markets.push(market);
  const last = market.sessions.at(-1) ?? "";
  clockAfterCloseOf(last);
  return market;
}

const session = (market: BackdatedMarket, index: number) => market.sessions[index] ?? "";

describe("a backdated paper fill (docs/adr/0092 'Backdated fills')", () => {
  it("fills a stock at that session's close and exits at the exit session's, as one operation", async () => {
    const market = await seed();
    const owner = await signUp("stock");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);

    const result = await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 1),
      exitSession: session(market, 3),
      target: { kind: "existing", portfolioId: paper.id },
    });
    expect(result).toMatchObject({
      status: "ok",
      portfolioId: paper.id,
      legs: [
        {
          ticker: market.underlying,
          entry: { price: "31.000000", priceSource: "close" },
          exit: { price: "32.000000", priceSource: "close" },
        },
      ],
    });

    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const fills = await ledger.listFills();
    // B3 default cost model: 0,03% of R$ 3.100,00 and of R$ 3.200,00.
    expect(
      fills.map(({ side, price, session, costsCentavos, source }) => ({
        side,
        price,
        session,
        costsCentavos,
        source,
      })),
    ).toEqual([
      {
        side: "buy",
        price: "31.000000",
        session: session(market, 1),
        costsCentavos: 93,
        source: "paper_backdated",
      },
      {
        side: "sell",
        price: "32.000000",
        session: session(market, 3),
        costsCentavos: 96,
        source: "paper_backdated",
      },
    ]);
    const [operation] = await ledger.listOperations();
    expect(operation).toMatchObject({
      status: "closed",
      openedAt: session(market, 1),
      closedAt: session(market, 3),
    });
    expect(new Set(fills.map((fill) => fill.operationId))).toEqual(new Set([operation?.id]));
  });

  it("leaves the operation open without an exit session", async () => {
    const market = await seed();
    const owner = await signUp("open");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const result = await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 2),
      target: { kind: "existing", portfolioId: paper.id },
    });
    expect(result).toMatchObject({ status: "ok", legs: [{ exit: null }] });
    const [operation] = await new PortfolioRepository(getDb(), owner, paper).listOperations();
    expect(operation).toMatchObject({ status: "open", openedAt: session(market, 2) });
  });

  it("refuses before history, off the calendar, not in the past, and with no candle that session", async () => {
    const market = await seed();
    const gappy = await seedBackdatedMarket(getDb(), {
      start: "1989-03-01",
      closes: CLOSES.map((close, index) => (index === 4 ? null : close)),
    });
    markets.push(gappy);
    const owner = await signUp("refusals");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const attempt = (overrides: Record<string, unknown>) =>
      simulateBackdatedAction({
        legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
        entrySession: session(market, 1),
        target: { kind: "existing", portfolioId: paper.id },
        ...overrides,
      });

    expect(await attempt({ entrySession: "1989-02-28" })).toEqual({
      status: "error",
      error: "before_history",
    });
    // 04/03/1989 is a Saturday.
    expect(await attempt({ entrySession: "1989-03-04" })).toEqual({
      status: "error",
      error: "not_a_session",
    });
    expect(await attempt({ entrySession: session(market, 9) })).toEqual({
      status: "error",
      error: "not_in_past",
    });
    expect(
      await attempt({
        legs: [{ ticker: gappy.underlying, side: "buy", quantity: 100 }],
        entrySession: session(gappy, 4),
      }),
    ).toEqual({ status: "error", error: "unpriced" });
    expect(
      await attempt({
        legs: [{ ticker: gappy.underlying, side: "buy", quantity: 100 }],
        exitSession: session(gappy, 4),
      }),
    ).toEqual({ status: "error", error: "unpriced" });
    expect(await attempt({ exitSession: session(market, 1) })).toEqual({
      status: "error",
      error: "exit_not_after_entry",
    });
    expect(await attempt({ exitSession: session(market, 9) })).toEqual({
      status: "error",
      error: "not_in_past",
    });
    expect(await attempt({ exitSession: "1989-03-04" })).toEqual({
      status: "error",
      error: "not_a_session",
    });
    expect(await attempt({ legs: [{ ticker: "QQQQ3", side: "buy", quantity: 100 }] })).toEqual({
      status: "error",
      error: "unknown_instrument",
    });
    expect(await attempt({ legs: [] })).toEqual({ status: "error", error: "invalid_input" });
    expect(await new PortfolioRepository(getDb(), owner, paper).listFills()).toEqual([]);
  });

  it("rolls a new portfolio back on refusal and creates it on success", async () => {
    const market = await seed();
    const owner = await signUp("new");
    currentUser = owner;
    const target = { kind: "new", name: "Retroativa", startingCash: "100.000,00" };

    expect(
      await simulateBackdatedAction({
        legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
        entrySession: "1989-03-04",
        target,
      }),
    ).toEqual({ status: "error", error: "not_a_session" });
    expect(
      (await new PortfoliosRepository(getDb(), owner).list()).filter((p) => p.kind === "paper"),
    ).toEqual([]);

    const ok = await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 1),
      target,
    });
    expect(ok.status).toBe("ok");
    const papers = (await new PortfoliosRepository(getDb(), owner).list()).filter(
      (p) => p.kind === "paper",
    );
    expect(papers).toMatchObject([{ name: "Retroativa", startingCashCentavos: 10_000_000 }]);
  });

  it("writes only into the session user's own, writable paper portfolio (isolation)", async () => {
    const market = await seed();
    const owner = await signUp("owner");
    const intruder = await signUp("intruder");
    const ownersPaper = await paperPortfolio(getDb(), owner);
    const archived = await paperPortfolio(getDb(), owner, "Arquivada");
    await new PortfoliosRepository(getDb(), owner).archive(archived);
    const legs = [{ ticker: market.underlying, side: "buy", quantity: 100 }];

    currentUser = intruder;
    expect(
      await simulateBackdatedAction({
        legs,
        entrySession: session(market, 1),
        target: { kind: "existing", portfolioId: ownersPaper.id },
      }),
    ).toEqual({ status: "error", error: "not_found" });
    expect(await new PortfolioRepository(getDb(), owner, ownersPaper).listFills()).toEqual([]);

    currentUser = owner;
    for (const portfolioId of [archived.id, (await realPortfolio(getDb(), owner)).id]) {
      expect(
        await simulateBackdatedAction({
          legs,
          entrySession: session(market, 1),
          target: { kind: "existing", portfolioId },
        }),
      ).toEqual({ status: "error", error: "not_found" });
    }

    currentUser = null;
    await expect(
      simulateBackdatedAction({
        legs,
        entrySession: session(market, 1),
        target: { kind: "existing", portfolioId: ownersPaper.id },
      }),
    ).rejects.toThrow();
  });

  it("shares Simular's account rate limit: the 21st call in a minute is refused", async () => {
    const market = await seed();
    // The limiter's bucket purge reads the database's own clock; a 1989 bucket would be purged.
    vi.useRealTimers();
    const owner = await signUp("rate-limit");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const attempt = () =>
      simulateBackdatedAction({
        legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
        entrySession: "1989-02-28",
        target: { kind: "existing", portfolioId: paper.id },
      });
    for (let call = 0; call < 20; call += 1) {
      expect(await attempt()).toEqual({ status: "error", error: "before_history" });
    }
    expect(await attempt()).toEqual({ status: "error", error: "rate_limited" });
  });

  it("prices an option leg at that session's close, and falls back to fair value when it did not trade", async () => {
    const prefix = "WBDT";
    const traded = `${prefix}C250`;
    const untraded = `${prefix}C350`;
    const market = await seed({
      options: [
        {
          ticker: traded,
          right: "call",
          strike: "25.00000000",
          expiryIndex: 8,
          closes: new Map([[3, "10.00"]]),
        },
        {
          ticker: untraded,
          right: "call",
          strike: "35.00000000",
          expiryIndex: 8,
          closes: new Map([[1, "1.20"]]),
        },
      ],
    });
    const owner = await signUp("options");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);

    const result = await simulateBackdatedAction({
      legs: [
        { ticker: traded, side: "buy", quantity: 100 },
        { ticker: untraded, side: "sell", quantity: 100 },
      ],
      entrySession: session(market, 3),
      exitSession: session(market, 9),
      target: { kind: "existing", portfolioId: paper.id },
    });
    expect(result).toEqual({ status: "error", error: "not_in_past" });

    const view = await buildOperationMarketView(
      getDb(),
      market.underlying,
      closeOf(session(market, 3)).toISOString(),
    );
    const pricing = await engine.priceOperation({
      view,
      at: closeOf(session(market, 3)).toISOString(),
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: tickerSchema.parse(untraded),
          quantity: quantitySchema.parse(100),
        },
      ],
    });
    if (!pricing.ok) throw new Error("reference pricing failed");
    const fairValue = pricing.value.legs[0]?.fairValue;
    if (!fairValue) throw new Error("no fair value to compare against");
    const expected = paperFillAt("option", "sell", fairValue, quantitySchema.parse(100), true);

    const ok = await simulateBackdatedAction({
      legs: [
        { ticker: traded, side: "buy", quantity: 100 },
        { ticker: untraded, side: "sell", quantity: 100 },
      ],
      entrySession: session(market, 3),
      target: { kind: "existing", portfolioId: paper.id },
    });
    // The traded leg's close, slipped 0,1% against a buy: 10,00 → 10,01.
    expect(ok).toMatchObject({
      status: "ok",
      legs: [
        { ticker: traded, entry: { price: "10.01", priceSource: "close" }, exit: null },
        { ticker: untraded, entry: { price: expected.price, priceSource: "fair_value" } },
      ],
    });
    const fills = await new PortfolioRepository(getDb(), owner, paper).listFills();
    expect(
      fills.map(({ ticker, price, costsCentavos, source }) => [
        ticker,
        price,
        costsCentavos,
        source,
      ]),
    ).toEqual([
      [
        traded,
        "10.010000",
        paperFillAt(
          "option",
          "buy",
          decimalStringSchema.parse("10.00"),
          quantitySchema.parse(100),
          true,
        ).costs,
        "paper_backdated",
      ],
      [untraded, `${expected.price}0000`, expected.costs, "paper_backdated"],
    ]);
  });

  it("marks a leg filled at fair value from its last trade before the curve's window, never as a premium-sized jump", async () => {
    const untraded = "WBDLC350";
    const market = await seed({
      options: [
        {
          ticker: untraded,
          right: "call",
          strike: "35.00000000",
          expiryIndex: 8,
          closes: new Map([[1, "1.20"]]),
        },
      ],
    });
    const owner = await signUp("lookback");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const result = await simulateBackdatedAction({
      legs: [{ ticker: untraded, side: "buy", quantity: 100 }],
      entrySession: session(market, 3),
      target: { kind: "existing", portfolioId: paper.id },
    });
    if (result.status !== "ok") throw new Error(`setup: ${result.error}`);
    expect(result.legs[0]?.entry.priceSource).toBe("fair_value");
    const [filled] = await new PortfolioRepository(getDb(), owner, paper).listFills();
    if (!filled) throw new Error("setup: no fill");

    const curve = await loadPaperEquityCurve(getDb(), owner, paper, new Date());
    if (!curve.ok) throw new Error(`curve refused: ${JSON.stringify(curve)}`);
    const [first] = curve.curve.points;
    expect(first?.session).toBe(session(market, 3));
    // Starting cash less the fill's costs, give or take the 0,1% slippage on the premium.
    const slippage = Math.ceil(Number(filled.price) * 100 * 100 * 0.001) + 1;
    expect(Math.abs((first?.pnl ?? 0) + filled.costsCentavos)).toBeLessThanOrEqual(slippage);
  });

  it("draws the CDI line over the year end, from the bank days B3 stays closed on too", async () => {
    // A year no other test seeds, with the weekdays of 2026.
    const sessions = ["1998-12-23", "1998-12-28", "1998-12-29", "1998-12-30", "1999-01-04"];
    const market = await seed({ sessions, closes: CLOSES.slice(0, sessions.length) });
    const owner = await signUp("year-end");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    expect(
      await simulateBackdatedAction({
        legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
        entrySession: session(market, 0),
        target: { kind: "existing", portfolioId: paper.id },
      }),
    ).toMatchObject({ status: "ok" });
    const cdiLine = async () => {
      const curve = await loadPaperEquityCurve(getDb(), owner, paper, new Date());
      if (!curve.ok) throw new Error(`curve refused: ${JSON.stringify(curve)}`);
      return curve.curve.benchmarks.cdi;
    };

    expect(await cdiLine()).toBeNull();

    // Stamped like SGS points: visible at the next session's open, as 12-23 and 12-30 are.
    await getDb()
      .insert(macroPoints)
      .values([
        { series: "cdi", date: "1998-12-24", asOf: openOf("1998-12-28"), annualRate: "0.1065" },
        { series: "cdi", date: "1998-12-31", asOf: openOf("1999-01-04"), annualRate: "0.1065" },
      ]);

    // 9 999 910 (R$ 100.000,00 less R$ 0,90 of costs) × 1.1065^(n/252), n = 0, 2, 3, 4, 6.
    expect(await cdiLine()).toEqual([9_999_910, 10_007_945, 10_011_965, 10_015_987, 10_024_035]);
  });

  it("refuses an exit after the earliest option leg's expiry", async () => {
    const market = await seed({
      options: [
        {
          ticker: "WBDXC250",
          right: "call",
          strike: "25.00000000",
          expiryIndex: 5,
          closes: new Map([
            [2, "8.00"],
            [6, "9.00"],
          ]),
        },
      ],
    });
    const owner = await signUp("expiry");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    expect(
      await simulateBackdatedAction({
        legs: [{ ticker: "WBDXC250", side: "buy", quantity: 100 }],
        entrySession: session(market, 2),
        exitSession: session(market, 6),
        target: { kind: "existing", portfolioId: paper.id },
      }),
    ).toEqual({ status: "error", error: "exit_after_expiry" });
  });

  it("lets a forward paper fill close an open backdated study, which stays a study (docs/adr/0092 'Backdated studies stay studies')", async () => {
    const market = await seed();
    const owner = await signUp("close-study");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const simulated = await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 1),
      target: { kind: "existing", portfolioId: paper.id },
    });
    if (simulated.status !== "ok") throw new Error(`setup: ${simulated.error}`);
    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const { ids: sellIds } = await ledger.insertFills([
      {
        ticker: market.underlying,
        assetClass: "stock",
        side: "sell",
        quantity: 100,
        price: decimalStringSchema.parse("38"),
        session: session(market, 9),
        costsCentavos: 0,
        expiry: null,
        source: "paper",
        importKey: null,
      },
    ]);

    expect(
      await groupFillsAction({
        portfolioId: paper.id,
        fillIds: sellIds,
        operationId: simulated.operationId,
      }),
    ).toEqual({ status: "ok" });
    const [operation] = await ledger.listOperations();
    expect(operation).toMatchObject({
      id: simulated.operationId,
      status: "closed",
      closedAt: session(market, 9),
    });
    expect(await getMyOperationSummary(simulated.operationId)).toMatchObject({ backdated: true });
  });

  it("refuses to add backdated fills to an operation that holds none (docs/adr/0092 'Backdated studies stay studies')", async () => {
    const market = await seed();
    const owner = await signUp("mixed");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const { ids: forwardIds } = await ledger.insertFills([
      {
        ticker: market.underlying,
        assetClass: "stock",
        side: "buy",
        quantity: 100,
        price: decimalStringSchema.parse("33"),
        session: session(market, 4),
        costsCentavos: 0,
        expiry: null,
        source: "paper",
        importKey: null,
      },
    ]);
    expect(
      await groupFillsAction({ portfolioId: paper.id, fillIds: forwardIds, operationId: null }),
    ).toEqual({ status: "ok" });
    const [forward] = await ledger.listOperations();
    if (!forward) throw new Error("setup: no forward operation");

    const simulated = await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 1),
      target: { kind: "existing", portfolioId: paper.id },
    });
    if (simulated.status !== "ok") throw new Error(`setup: ${simulated.error}`);
    expect((await ledger.ungroup(simulated.operationId)).ok).toBe(true);
    const backdatedIds = (await ledger.listFills())
      .filter((fill) => fill.source === "paper_backdated")
      .map((fill) => fill.id);

    expect(
      await groupFillsAction({
        portfolioId: paper.id,
        fillIds: backdatedIds,
        operationId: forward.id,
      }),
    ).toEqual({ status: "error", error: "mixed_backdated" });
    expect(
      (await ledger.listFills())
        .filter((fill) => fill.operationId === forward.id)
        .map((fill) => fill.source),
    ).toEqual(["paper"]);
  });

  describe("rebases the exit through corporate actions between entry and exit (docs/adr/0092)", () => {
    const simulateAcross = async (
      factor: string | { exIndex: number; factor: string }[],
      quantity: number,
    ) => {
      const factors = typeof factor === "string" ? [{ exIndex: 3, factor }] : factor;
      const market = await seed({ factors });
      const owner = await signUp(`factor-${factors.map((entry) => entry.factor).join("-")}`);
      currentUser = owner;
      const paper = await paperPortfolio(getDb(), owner);
      const result = await simulateBackdatedAction({
        legs: [{ ticker: market.underlying, side: "buy", quantity }],
        entrySession: session(market, 1),
        exitSession: session(market, 5),
        target: { kind: "existing", portfolioId: paper.id },
      });
      return { market, owner, paper, result };
    };

    it("sells 200 after a 2:1 split, closes the operation and stops the curve at the exit", async () => {
      const { market, owner, paper, result } = await simulateAcross("0.5", 100);
      expect(result.status).toBe("ok");
      const ledger = new PortfolioRepository(getDb(), owner, paper);
      expect((await ledger.listFills()).map(({ side, quantity }) => [side, quantity])).toEqual([
        ["buy", 100],
        ["sell", 200],
      ]);
      const [operation] = await ledger.listOperations();
      expect(operation).toMatchObject({ status: "closed", closedAt: session(market, 5) });
      const curve = await loadPaperEquityCurve(getDb(), owner, paper, new Date());
      if (!curve.ok) throw new Error(`curve refused: ${JSON.stringify(curve)}`);
      // R$ 100.000,00 − 100 × 31,00 − R$ 0,93 + 200 × 34,00 − R$ 2,04 (0,03% of R$ 6.800,00).
      expect(curve.curve.points.at(-1)).toMatchObject({
        session: session(market, 5),
        cash: 10_369_703,
        equity: 10_369_703,
        pnl: 369_703,
      });
    });

    it("sells 100 across a 2:1 split and a later 2:1 grouping", async () => {
      const { owner, paper, result } = await simulateAcross(
        [
          { exIndex: 2, factor: "0.5" },
          { exIndex: 4, factor: "2" },
        ],
        100,
      );
      expect(result.status).toBe("ok");
      const ledger = new PortfolioRepository(getDb(), owner, paper);
      expect((await ledger.listFills()).map(({ side, quantity }) => [side, quantity])).toEqual([
        ["buy", 100],
        ["sell", 100],
      ]);
      expect(await ledger.listOperations()).toMatchObject([{ status: "closed" }]);
    });

    it("sells 110 after a 10% bonus stored at 8 decimals (#505)", async () => {
      const { owner, paper, result } = await simulateAcross("0.90909091", 100);
      expect(result.status).toBe("ok");
      const ledger = new PortfolioRepository(getDb(), owner, paper);
      expect((await ledger.listFills()).map(({ side, quantity }) => [side, quantity])).toEqual([
        ["buy", 100],
        ["sell", 110],
      ]);
      expect(await ledger.listOperations()).toMatchObject([{ status: "closed" }]);
    });

    it("sells 50 after a 2:1 grouping", async () => {
      const { owner, paper, result } = await simulateAcross("2", 100);
      expect(result.status).toBe("ok");
      const ledger = new PortfolioRepository(getDb(), owner, paper);
      expect((await ledger.listFills()).map(({ side, quantity }) => [side, quantity])).toEqual([
        ["buy", 100],
        ["sell", 50],
      ]);
      expect(await ledger.listOperations()).toMatchObject([{ status: "closed" }]);
    });

    it("sells the whole shares an event delivered, leaving the fraction", async () => {
      const { owner, paper, result } = await simulateAcross("2", 101);
      expect(result.status).toBe("ok");
      const ledger = new PortfolioRepository(getDb(), owner, paper);
      expect((await ledger.listFills()).map(({ side, quantity }) => [side, quantity])).toEqual([
        ["buy", 101],
        ["sell", 50],
      ]);
      expect(await ledger.listOperations()).toMatchObject([{ status: "closed" }]);
    });

    it("refuses an exit when an event left less than one unit of the leg", async () => {
      const { owner, paper, result } = await simulateAcross("200", 101);
      expect(result).toEqual({ status: "error", error: "fractional_exit" });
      expect(await new PortfolioRepository(getDb(), owner, paper).listFills()).toEqual([]);
    });
  });

  it("refuses option legs with different expiries before pricing them", async () => {
    const market = await seed({
      options: [
        {
          ticker: "WBDEC250",
          right: "call",
          strike: "25.00000000",
          expiryIndex: 6,
          closes: new Map([[2, "8.00"]]),
        },
        {
          ticker: "WBDFC250",
          right: "call",
          strike: "25.00000000",
          expiryIndex: 8,
          closes: new Map([[2, "9.00"]]),
        },
      ],
    });
    const owner = await signUp("expiries");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    expect(
      await simulateBackdatedAction({
        legs: [
          { ticker: "WBDEC250", side: "buy", quantity: 100 },
          { ticker: "WBDFC250", side: "sell", quantity: 100 },
        ],
        entrySession: session(market, 2),
        target: { kind: "existing", portfolioId: paper.id },
      }),
    ).toEqual({ status: "error", error: "mixed_expiries" });
    expect(await new PortfolioRepository(getDb(), owner, paper).listFills()).toEqual([]);
  });

  it("bounds the entry and exit sessions from the first ingested session to the one before the booking session", async () => {
    const market = await seed();
    const window = await paperEntryWindow(getDb());
    if (!window) throw new Error("setup: no paper entry window");
    const bounds = await backdatedSessionBounds(getDb(), window);
    expect(bounds?.last).toBe(session(market, market.sessions.length - 2));
    expect(bounds && bounds.first <= session(market, 0)).toBe(true);
  });

  it("marks the operation page's summary as a backdated study", async () => {
    const market = await seed();
    const owner = await signUp("summary");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const result = await simulateBackdatedAction({
      legs: [{ ticker: market.underlying, side: "buy", quantity: 100 }],
      entrySession: session(market, 1),
      target: { kind: "existing", portfolioId: paper.id },
    });
    if (result.status !== "ok") throw new Error(`setup: ${result.error}`);
    expect(await getMyOperationSummary(result.operationId)).toMatchObject({ backdated: true });
  });
});
