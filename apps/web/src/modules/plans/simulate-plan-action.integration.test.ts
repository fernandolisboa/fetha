import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  centavosSchema,
  decimalStringSchema,
  type ContemplatedLeg,
  type PlanRules,
  type Ticker,
} from "@fetha/contracts";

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
import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";
import { PortfolioRepository } from "@/modules/portfolio/portfolio-repository";
import { PortfoliosRepository } from "@/modules/portfolio/portfolios-repository";
import { RiskProfileRepository } from "@/modules/portfolio/risk-profile-repository";
import { contemplatedOperations } from "@/modules/portfolio/schema";
import { structures } from "@/modules/strategies/schema";

import { PlanRulesRepository } from "./plan-rules-repository";
import { operationPlanRules } from "./schema";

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

const { simulatePlanAction } = await import("./simulate-plan-action");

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
  const email = `fetha-simulate-plan-${label}-${crypto.randomUUID()}@example.com`;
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

function planRules(): PlanRules {
  return {
    recipeId: "covered-call",
    summary: "A Fetha montou essa posição.",
    exitRules: [{ rule: { kind: "days_before_expiry", businessDays: 5 }, session: "1988-03-03" }],
    roll: { applies: false, session: null },
  };
}

// A covered call the user built and planned: 100 shares bought, one lot of the 32 call sold.
async function plannedCoveredCall(owner: CurrentUser, underlying: Ticker, call: string) {
  const db = getDb();
  await db
    .insert(structures)
    .values({
      id: "stock",
      name: "Compra de ação",
      legs: [{ role: "stock", side: "buy", ratio: 1 }],
    })
    .onConflictDoNothing();
  const legs = [
    { role: "stock", side: "buy", ticker: underlying, quantity: 100 },
    { role: "call", side: "sell", ticker: call, quantity: 100 },
  ] as ContemplatedLeg[];
  const [contemplated] = await db
    .insert(contemplatedOperations)
    .values({
      userId: owner.id,
      structureId: "stock",
      underlying,
      legs,
      session: "1988-03-03",
      netPremiumCentavos: -285000,
    })
    .returning({ id: contemplatedOperations.id });
  if (!contemplated) throw new Error("failed to insert contemplated operation");
  await new PlanRulesRepository(db, owner).save({
    contemplatedOperationId: contemplated.id,
    recipeId: "covered-call",
    rules: planRules(),
  });
  return contemplated.id;
}

async function seedMarket(): Promise<PaperMarket & { call: string }> {
  const underlying = randomUnderlying("W");
  const call = `${underlying.slice(0, 4)}C320`;
  const market = await seedPaperMarket(getDb(), underlying, () => [
    { ticker: call, strike: "32.00000000", close: "1.500000" },
  ]);
  seededMarkets.push(market);
  return { ...market, call };
}

function legsOf(fills: { ticker: string; side: string; quantity: number; price: string }[]) {
  return fills.map(({ ticker, side, quantity, price }) => ({ ticker, side, quantity, price }));
}

describe("simulatePlanAction (docs/adr/0085 'Simular')", () => {
  it("writes the plan's legs as paper fills of one operation in a new paper portfolio", async () => {
    const market = await seedMarket();
    afterCloseOf(market.tradeDay);
    const owner = await signUp("new");
    currentUser = owner;
    const contemplatedId = await plannedCoveredCall(owner, market.underlying, market.call);

    const result = await simulatePlanAction(contemplatedId, {
      kind: "new",
      name: "Lançamentos",
      startingCash: "50.000,00",
    });
    if (result.status !== "ok") throw new Error(`expected ok, got ${result.error}`);

    const db = getDb();
    const portfolio = await new PortfoliosRepository(db, owner).resolve(result.portfolioId);
    expect(portfolio).toMatchObject({
      kind: "paper",
      name: "Lançamentos",
      startingCashCentavos: 5_000_000,
    });
    if (!portfolio) throw new Error("unreachable");
    const ledger = new PortfolioRepository(db, owner, portfolio);
    const fills = await ledger.listFills();
    expect(legsOf(fills)).toEqual([
      { ticker: market.underlying, side: "buy", quantity: 100, price: "30.000000" },
      { ticker: market.call, side: "sell", quantity: 100, price: "1.500000" },
    ]);
    expect(fills.map((fill) => [fill.source, fill.session, fill.costsCentavos])).toEqual([
      ["paper", market.tradeDay, 90],
      ["paper", market.tradeDay, 119],
    ]);
    expect(fills.every((fill) => fill.operationId === result.operationId)).toBe(true);
    expect(await ledger.listOperations()).toEqual([
      expect.objectContaining({
        id: result.operationId,
        status: "open",
        underlying: market.underlying,
      }),
    ]);

    const [rules] = await db
      .select({ operationId: operationPlanRules.operationId })
      .from(operationPlanRules)
      .where(eq(operationPlanRules.contemplatedOperationId, contemplatedId));
    expect(rules?.operationId).toBeNull();
    expect(
      await new PortfolioRepository(db, owner, await realPortfolio(db, owner)).listFills(),
    ).toEqual([]);
  });

  it("adds a second operation to a paper portfolio the user already has", async () => {
    const market = await seedMarket();
    afterCloseOf(market.tradeDay);
    const owner = await signUp("existing");
    currentUser = owner;
    const contemplatedId = await plannedCoveredCall(owner, market.underlying, market.call);
    const paper = await paperPortfolio(getDb(), owner);

    const first = await simulatePlanAction(contemplatedId, {
      kind: "existing",
      portfolioId: paper.id,
    });
    const second = await simulatePlanAction(contemplatedId, {
      kind: "existing",
      portfolioId: paper.id,
    });
    expect(first).toMatchObject({ status: "ok", portfolioId: paper.id });
    expect(second).toMatchObject({ status: "ok", portfolioId: paper.id });
    const operations = await new PortfolioRepository(getDb(), owner, paper).listOperations();
    expect(operations).toHaveLength(2);
  });

  it("asks for every leg's price once today's session has opened, the last close only a hint", async () => {
    const market = await seedMarket();
    const today = market.sessions[3] ?? "";
    duringSession(today);
    const owner = await signUp("look-ahead");
    currentUser = owner;
    const contemplatedId = await plannedCoveredCall(owner, market.underlying, market.call);
    const target = { kind: "new", name: "Hoje", startingCash: "50.000,00" } as const;

    expect(await simulatePlanAction(contemplatedId, target)).toEqual({
      status: "error",
      error: "prices_required",
      legs: [
        {
          ticker: market.underlying,
          side: "buy",
          quantity: 100,
          lastClose: { session: market.tradeDay, price: "30.000000" },
        },
        {
          ticker: market.call,
          side: "sell",
          quantity: 100,
          lastClose: { session: market.tradeDay, price: "1.500000" },
        },
      ],
    });
    expect(
      await simulatePlanAction(contemplatedId, {
        ...target,
        prices: { [market.underlying]: "31,00" },
      }),
    ).toMatchObject({ status: "error", error: "prices_required" });
    expect(
      (await new PortfoliosRepository(getDb(), owner).list()).filter((ref) => ref.kind === "paper"),
    ).toEqual([]);

    const result = await simulatePlanAction(contemplatedId, {
      ...target,
      prices: { [market.underlying]: "31,00", [market.call]: "1,40" },
    });
    if (result.status !== "ok") throw new Error(`expected ok, got ${result.error}`);
    const portfolio = await new PortfoliosRepository(getDb(), owner).resolve(result.portfolioId);
    if (!portfolio) throw new Error("unreachable");
    const fills = await new PortfolioRepository(getDb(), owner, portfolio).listFills();
    expect(fills.map(({ ticker, price, session }) => [ticker, price, session])).toEqual([
      [market.underlying, "31.000000", today],
      [market.call, "1.400000", today],
    ]);
  });

  it("asks for prices when a leg's series did not trade at the latest close, today still closed", async () => {
    const market = await seedMarket();
    const latest = market.sessions[4] ?? "";
    afterCloseOf(latest);
    const owner = await signUp("stale-leg");
    currentUser = owner;
    const contemplatedId = await plannedCoveredCall(owner, market.underlying, market.call);
    const target = { kind: "new", name: "Série parada", startingCash: "50.000,00" } as const;

    expect(await simulatePlanAction(contemplatedId, target)).toEqual({
      status: "error",
      error: "prices_required",
      legs: [
        {
          ticker: market.underlying,
          side: "buy",
          quantity: 100,
          lastClose: { session: latest, price: "30.000000" },
        },
        {
          ticker: market.call,
          side: "sell",
          quantity: 100,
          lastClose: { session: market.tradeDay, price: "1.500000" },
        },
      ],
    });
    expect(
      (await new PortfoliosRepository(getDb(), owner).list()).filter((ref) => ref.kind === "paper"),
    ).toEqual([]);

    // The stock still has its current close to default to; only the stale call needs a price.
    const result = await simulatePlanAction(contemplatedId, {
      ...target,
      prices: { [market.call]: "1,40" },
    });
    if (result.status !== "ok") throw new Error(`expected ok, got ${result.error}`);
    const portfolio = await new PortfoliosRepository(getDb(), owner).resolve(result.portfolioId);
    if (!portfolio) throw new Error("unreachable");
    const fills = await new PortfolioRepository(getDb(), owner, portfolio).listFills();
    expect(
      fills.map(({ ticker, price, session, costsCentavos }) => [
        ticker,
        price,
        session,
        costsCentavos,
      ]),
    ).toEqual([
      [market.underlying, "30.000000", latest, 90],
      [market.call, "1.400000", latest, 118],
    ]);
  });

  it("warns, never blocks, when the legs breach the risk profile read against the starting cash", async () => {
    const market = await seedMarket();
    afterCloseOf(market.tradeDay);
    const owner = await signUp("limits");
    currentUser = owner;
    await new RiskProfileRepository(getDb(), owner).declare({
      declaredCapital: centavosSchema.parse(100_000_000),
      limits: {
        maxLossPerOperation: decimalStringSchema.parse("0.5"),
        maxExposurePerOperation: decimalStringSchema.parse("0.1"),
        maxOpenOperations: 5,
        maxPremiumBought: decimalStringSchema.parse("0.5"),
      },
    });
    const contemplatedId = await plannedCoveredCall(owner, market.underlying, market.call);

    const roomy = await simulatePlanAction(contemplatedId, {
      kind: "new",
      name: "Folgada",
      startingCash: "1.000.000,00",
    });
    expect(roomy).toMatchObject({ status: "ok", limitBreaches: [] });

    const tight = await simulatePlanAction(contemplatedId, {
      kind: "new",
      name: "Apertada",
      startingCash: "5.000,00",
    });
    if (tight.status !== "ok") throw new Error(`expected ok, got ${tight.error}`);
    expect(tight.limitBreaches).toEqual(
      expect.arrayContaining([expect.objectContaining({ limit: "maxExposurePerOperation" })]),
    );
    const portfolio = await new PortfoliosRepository(getDb(), owner).resolve(tight.portfolioId);
    if (!portfolio) throw new Error("unreachable");
    expect(await new PortfolioRepository(getDb(), owner, portfolio).listFills()).toHaveLength(2);
  });

  it("refuses the real portfolio, an archived paper one and invalid starting cash", async () => {
    const market = await seedMarket();
    afterCloseOf(market.tradeDay);
    const owner = await signUp("refusals");
    currentUser = owner;
    const contemplatedId = await plannedCoveredCall(owner, market.underlying, market.call);
    const real = await realPortfolio(getDb(), owner);
    const archived = await paperPortfolio(getDb(), owner, "Arquivada");
    await new PortfoliosRepository(getDb(), owner).archive(archived);

    expect(
      await simulatePlanAction(contemplatedId, { kind: "existing", portfolioId: real.id }),
    ).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(
      await simulatePlanAction(contemplatedId, { kind: "existing", portfolioId: archived.id }),
    ).toEqual({ status: "error", error: "not_found" });
    expect(
      await simulatePlanAction(contemplatedId, { kind: "new", name: "Zero", startingCash: "0" }),
    ).toEqual({ status: "error", error: "invalid_input" });
    expect(
      await simulatePlanAction(contemplatedId, {
        kind: "new",
        name: "Bilhão e um centavo",
        startingCash: "1.000.000.000,01",
      }),
    ).toEqual({ status: "error", error: "invalid_input" });
    expect(
      (await new PortfoliosRepository(getDb(), owner).list()).map((ref) => ref.id).sort(),
    ).toEqual([real.id, archived.id].sort());
  });

  it("user B cannot simulate user A's plan, nor simulate into user A's paper portfolio", async () => {
    const market = await seedMarket();
    afterCloseOf(market.tradeDay);
    const a = await signUp("iso-a");
    const b = await signUp("iso-b");
    const aPlan = await plannedCoveredCall(a, market.underlying, market.call);
    const aPaper = await paperPortfolio(getDb(), a, "Do A");
    const bPlan = await plannedCoveredCall(b, market.underlying, market.call);

    currentUser = b;
    expect(
      await simulatePlanAction(aPlan, { kind: "new", name: "Cópia", startingCash: "1000" }),
    ).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await simulatePlanAction(bPlan, { kind: "existing", portfolioId: aPaper.id })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(
      (await new PortfoliosRepository(getDb(), b).list()).filter((ref) => ref.kind === "paper"),
    ).toEqual([]);
    expect(await new PortfolioRepository(getDb(), a, aPaper).listFills()).toEqual([]);
  });
});
