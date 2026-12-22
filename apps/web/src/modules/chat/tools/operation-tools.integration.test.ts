import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  analysisFactsSchema,
  decimalStringSchema,
  planRulesSchema,
  quantitySchema,
  riskProfileSchema,
  sessionDateSchema,
  tickerSchema,
  type ContemplatedLeg,
} from "@fetha/contracts";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { seedOperation } from "@/db/test/held-operation";
import { seedSuggestion, type SeededSuggestion } from "@/db/test/suggestion";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { user } from "@/modules/auth/schema";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { ensureMonthlyPartition } from "@/modules/market-data/repositories/partitions";
import {
  candles,
  corporateActionFactors,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";
import { PlanRulesRepository } from "@/modules/plans/plan-rules-repository";
import { OperationsRepository } from "@/modules/portfolio/operations-repository";
import { RiskProfileRepository } from "@/modules/portfolio/risk-profile-repository";
import { contemplatedOperations, operations } from "@/modules/portfolio/schema";
import { catalog } from "@/modules/strategies/catalog";
import { structures } from "@/modules/strategies/schema";

import type { ChatSubject, ChatToolName } from "../types";
import type { ChatToolOutcome } from "./tool";

let currentUser: CurrentUser | null = null;

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  const signedIn = () => {
    if (!currentUser) throw new actual.UnauthenticatedError();
    return currentUser;
  };
  return {
    ...actual,
    requireUser: () => Promise.resolve(signedIn()),
    forCurrentUser: <T extends UserScopedRepository>(
      db: ReturnType<typeof getDb>,
      Repository: new (db: ReturnType<typeof getDb>, user: CurrentUser) => T,
    ) => Promise.resolve(new Repository(db, signedIn())),
  };
});

const { chatTools } = await import("./index");

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date();
const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 3).toUpperCase();
const UNDERLYING = tickerSchema.parse(`ZP${suffix}3`);
// The names `seedSuggestion` derives from the underlying.
const CALL_LOW = tickerSchema.parse(`${UNDERLYING.slice(0, 4)}G310`);
const CALL_HIGH = tickerSchema.parse(`${UNDERLYING.slice(0, 4)}G330`);
const sessions = Array.from({ length: 151 }, (_, i) => new Date(NOW.getTime() + (i - 120) * DAY_MS))
  .filter((date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
  .map((date) => sessionDateSchema.parse(date.toISOString().slice(0, 10)));
const traded = sessions.filter((date) => date < NOW.toISOString().slice(0, 10));
function tradedAgo(count: number) {
  const session = traded.at(-count);
  if (!session) throw new Error("test setup: not enough sessions");
  return session;
}
const lastSession = tradedAgo(1);
const expiry = sessions.at(-1) ?? lastSession;
const seededSessions: string[] = [];
const emails: string[] = [];
const hundred = quantitySchema.parse(100);
const LEGS: ContemplatedLeg[] = [
  { role: "call", side: "buy", ticker: CALL_LOW, quantity: hundred },
  { role: "call", side: "sell", ticker: CALL_HIGH, quantity: hundred },
];
const VARIATION = { legs: [{ side: "buy", ticker: CALL_LOW, quantity: 100 }] };

let owner: CurrentUser;
let stranger: CurrentUser;
let subjects: Record<"held" | "rolled" | "contemplated" | "suggestion" | "draft", ChatSubject>;
let suggestion: SeededSuggestion;
let secrets: string[];
let heldId: string;

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-operation-tools-${label}-${crypto.randomUUID()}@example.com`;
  emails.push(email);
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
  await new RiskProfileRepository(getDb(), row).declare(
    riskProfileSchema.parse({
      declaredCapital: 987_654_321,
      limits: {
        maxLossPerOperation: "0.000007",
        maxExposurePerOperation: "0.000003",
        maxOpenOperations: 47,
        maxPremiumBought: "0.000001",
      },
    }),
  );
  return row;
}

async function hold(person: CurrentUser) {
  return seedOperation(getDb(), person, [
    {
      ticker: CALL_LOW,
      side: "buy",
      quantity: 100,
      price: "1.200000",
      session: tradedAgo(5),
      expiry,
    },
    {
      ticker: CALL_HIGH,
      side: "sell",
      quantity: 100,
      price: "0.600000",
      session: tradedAgo(5),
      expiry,
    },
  ]);
}

beforeAll(async () => {
  const db = getDb();
  await db
    .insert(structures)
    .values(catalog.map(({ structure: { id, name, legs } }) => ({ id, name, legs })))
    .onConflictDoNothing();
  const inserted = await db
    .insert(tradingSessions)
    .values(
      sessions.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    )
    .onConflictDoNothing()
    .returning({ date: tradingSessions.date });
  seededSessions.push(...inserted.map((row) => row.date));
  for (const session of traded) {
    await upsertDailyCandles(db, session, new Date(`${session}T20:00:00.000Z`), [
      cotahistStockRowSchema.parse({
        kind: "stock",
        session,
        ticker: UNDERLYING,
        open: "31.000000",
        high: "31.000000",
        low: "31.000000",
        average: "31.000000",
        close: "31.000000",
        trades: 100,
        tradedQuantity: 10_000,
      }),
    ]);
  }
  const series = [
    { ticker: CALL_LOW, strike: "31.00000000", price: "1.500000" },
    { ticker: CALL_HIGH, strike: "33.00000000", price: "0.700000" },
  ];
  await db.insert(optionSeries).values(
    series.map(({ ticker, strike }) => ({
      isin: `ISIN-${ticker}-${suffix}`,
      ticker,
      underlying: UNDERLYING,
      right: "call" as const,
      strike,
      expiry,
      style: "european" as const,
      asOf: new Date(`${tradedAgo(traded.length)}T13:00:00.000Z`),
    })),
  );
  await ensureMonthlyPartition(db, "option_daily_prices", lastSession);
  await db.insert(optionDailyPrices).values(
    series.map(({ ticker, strike, price }) => ({
      ticker,
      session: lastSession,
      asOf: new Date(`${lastSession}T20:00:00.000Z`),
      right: "call" as const,
      strike,
      expiry,
      average: price,
      close: price,
      trades: 9,
      tradedQuantity: 900,
    })),
  );

  owner = await newUser("owner");
  stranger = await newUser("stranger");
  const held = await hold(owner);
  const successor = await hold(owner);
  heldId = successor.operationId;
  await db
    .update(operations)
    .set({ rolledFromOperationId: held.operationId })
    .where(eq(operations.id, successor.operationId));
  const { id: contemplatedId } = await new OperationsRepository(db, owner).save({
    structureId: "bull-call-spread",
    underlying: UNDERLYING,
    legs: LEGS,
    session: lastSession,
    netPremiumCentavos: -8000 as never,
    maxLossCentavos: 8000 as never,
    maxGainCentavos: 12000 as never,
    breachedLimits: [],
  });
  const { id: rulesId } = await new PlanRulesRepository(db, owner).save({
    contemplatedOperationId: contemplatedId,
    recipeId: "bull-call-spread-low-iv",
    rules: planRulesSchema.parse({
      recipeId: "bull-call-spread-low-iv",
      summary: `${"Plano de teste ".repeat(30)}fim.`,
      exitRules: [{ rule: { kind: "days_before_expiry", businessDays: 5 }, session: expiry }],
      roll: { applies: false, session: null },
    }),
  });
  suggestion = await seedSuggestion(db, UNDERLYING, lastSession, expiry);
  subjects = {
    held: { kind: "held_operation", ticker: UNDERLYING, id: successor.operationId },
    rolled: { kind: "held_operation", ticker: UNDERLYING, id: held.operationId },
    contemplated: { kind: "contemplated_operation", ticker: UNDERLYING, id: contemplatedId },
    suggestion: { kind: "suggestion", ticker: UNDERLYING, id: suggestion.id },
    draft: {
      kind: "draft_operation",
      ticker: UNDERLYING,
      draft: { legs: LEGS, recipeId: "bull-call-spread-low-iv" },
    },
  };
  secrets = [
    held.operationId,
    successor.operationId,
    contemplatedId,
    rulesId,
    suggestion.id,
    ...held.fillIds,
    owner.id,
    "987654321",
    "9.876.543,21",
    "0.000007",
    "0.000003",
    "0.000001",
    "0,000007",
    "0,000003",
    "0,000001",
  ];
}, 120_000);

afterAll(async () => {
  const db = getDb();
  for (const email of emails) await deleteTestUser(db, email);
  await suggestion.cleanup();
  await db
    .delete(optionDailyPrices)
    .where(inArray(optionDailyPrices.ticker, [CALL_LOW, CALL_HIGH]));
  await db.delete(optionSeries).where(eq(optionSeries.underlying, UNDERLYING));
  await db.delete(candles).where(eq(candles.ticker, UNDERLYING));
  if (seededSessions.length > 0) {
    await db.delete(tradingSessions).where(inArray(tradingSessions.date, seededSessions));
  }
});

async function planRules(person: CurrentUser, summary: string, operationId: string) {
  const db = getDb();
  const { id } = await new OperationsRepository(db, person).save({
    structureId: "bull-call-spread",
    underlying: UNDERLYING,
    legs: LEGS,
    session: lastSession,
    netPremiumCentavos: -8000 as never,
    maxLossCentavos: 8000 as never,
    maxGainCentavos: 12000 as never,
    breachedLimits: [],
  });
  const repository = new PlanRulesRepository(db, person);
  await repository.save({
    contemplatedOperationId: id,
    recipeId: "bull-call-spread-low-iv",
    rules: planRulesSchema.parse({
      recipeId: "bull-call-spread-low-iv",
      summary,
      exitRules: [{ rule: { kind: "days_before_expiry", businessDays: 5 }, session: expiry }],
      roll: { applies: false, session: null },
    }),
  });
  const linked = await repository.linkOperation(id, operationId);
  if (!linked.ok) throw new Error("test setup: plan not linked");
  return {
    remove: async () => {
      await db.delete(contemplatedOperations).where(eq(contemplatedOperations.id, id));
    },
  };
}

async function run(
  name: ChatToolName,
  subject: ChatSubject,
  input: unknown,
): Promise<ChatToolOutcome> {
  const tool = chatTools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool.run({ db: getDb(), now: new Date(), subject, wroteFigure: () => true }, input);
}

async function facts(name: ChatToolName, subject: ChatSubject, input: unknown) {
  const outcome = await run(name, subject, input);
  if (!outcome.ok) throw new Error(`${name}: ${outcome.error}`);
  const parsed = analysisFactsSchema.parse(outcome.facts);
  const json = JSON.stringify(outcome.facts);
  expect(json.length).toBeLessThan(20_000);
  for (const secret of secrets) expect(json).not.toContain(secret);
  return { outcome, facts: parsed };
}

const PARTIAL =
  "Only part of this operation's prices was typed: ask the investor for the others, " +
  "the underlying's included.";
const spot = { ticker: UNDERLYING, price: decimalStringSchema.parse("32.4") };

describe("read_operation", () => {
  it("reads a held operation: entry prices, result so far, payoff at the prices paid", async () => {
    currentUser = owner;

    const { outcome, facts: read } = await facts("read_operation", subjects.held, {});

    expect(read).toMatchObject({
      kind: "held_operation",
      underlying: UNDERLYING,
      structure: "Trava de alta com calls",
      legs: [
        { ticker: CALL_LOW, entryPrice: "R$ 1,20" },
        { ticker: CALL_HIGH, entryPrice: "R$ 0,60" },
      ],
      resultSoFar: "R$ 20,00",
      atPricesPaid: { maxLoss: "R$ 60,00", maxGain: "R$ 140,00" },
      notes: [],
      rolls: [expect.objectContaining({ open: "sim" }) as object],
    });
    expect(read.probabilityOfProfit).toMatch(/%$/);
    expect(JSON.stringify(read.pricing)).not.toContain("priceSource");
    expect(outcome.assumedPrices).toEqual([]);
    expect(outcome.structure?.structureId).toBe("bull-call-spread");
    expect(outcome.sessions[0]).toEqual({
      ticker: UNDERLYING,
      session: lastSession,
    });
  });

  it("prices at what was typed and estimates the options left out", async () => {
    currentUser = owner;

    const { outcome, facts: read } = await facts("read_operation", subjects.held, {
      prices: [{ ticker: UNDERLYING, price: "32,40" }],
    });

    expect(read.prices).toMatchObject([
      { origin: "typed", price: "R$ 32,40", lastClose: "R$ 31,00" },
      { origin: "estimated", lastClose: "R$ 1,50" },
      { origin: "estimated", lastClose: "R$ 0,70" },
    ]);
    expect(outcome.assumedPrices.map((price) => [price.ticker, price.origin])).toEqual([
      [UNDERLYING, "typed"],
      [CALL_LOW, "estimated"],
      [CALL_HIGH, "estimated"],
    ]);
  });

  it("leaves out what compares an option's price of now with the last close's spot", async () => {
    currentUser = owner;

    const { facts: read } = await facts("read_operation", subjects.contemplated, {
      prices: [
        { ticker: CALL_LOW, price: "2" },
        { ticker: CALL_HIGH, price: "0,90" },
      ],
    });

    expect(read).toMatchObject({
      probabilityOfProfit: null,
      pricing: {
        greeks: null,
        notes: expect.arrayContaining(["underlying_price_missing"]) as string[],
        legs: [
          { greeks: null, impliedVolatility: null, fairValue: null },
          { greeks: null, impliedVolatility: null, fairValue: null },
        ],
      },
    });
  });

  it.each(["price_structure", "read_operation"] as const)(
    "%s asks for the other prices when only part was typed",
    async (name) => {
      currentUser = owner;
      const prices = [{ ticker: CALL_LOW, price: "2" }];
      const input =
        name === "read_operation"
          ? { prices }
          : {
              underlying: UNDERLYING,
              legs: LEGS.map(({ side, ticker, quantity }) => ({ side, ticker, quantity })),
              prices,
            };

      expect(await run(name, subjects.contemplated, input)).toEqual({ ok: false, error: PARTIAL });
    },
  );

  it("reads a plan's rules, with the summary cut to fit", async () => {
    currentUser = owner;

    const { facts: read } = await facts("read_operation", subjects.contemplated, {});

    expect(read).toMatchObject({
      kind: "contemplated_operation",
      rules: { exitRules: [{ rule: { kind: "days_before_expiry", businessDays: "5" } }] },
    });
    expect((read.rules as { summary: string[] }).summary.length).toBeGreaterThan(1);
  });

  it("reads a suggestion and a draft with their rules", async () => {
    currentUser = owner;

    const suggested = await facts("read_operation", subjects.suggestion, {});
    const drafted = await facts("read_operation", subjects.draft, {});

    expect(suggested.facts).toMatchObject({
      legs: [{ entryPrice: "R$ 1,90" }, { entryPrice: "R$ 0,95" }],
      recipe: { expectedMove: expect.any(String) as string },
    });
    expect(drafted.facts).toMatchObject({
      kind: "draft_operation",
      rules: {
        exitRules: expect.any(Array) as unknown[],
        roll: { applies: expect.any(String) as string },
      },
    });
  });

  it("gives a draft of an unknown recipe no rules", async () => {
    currentUser = owner;

    const { facts: read } = await facts(
      "read_operation",
      { kind: "draft_operation", ticker: UNDERLYING, draft: { legs: LEGS, recipeId: "nope" } },
      {},
    );

    expect(read.rules).toBeNull();
  });

  it("carries the rules of the plan a held operation was executed from, never another user's", async () => {
    const theirs = await hold(stranger);
    const foreign = await planRules(stranger, "Regras de outra pessoa.", theirs.operationId);
    currentUser = owner;
    const before = await facts("read_operation", subjects.held, {});
    const executed = await planRules(owner, "Sair antes do vencimento.", heldId);
    try {
      const after = await facts("read_operation", subjects.held, {});

      expect(before.facts.rules).toBeNull();
      expect(after.facts.rules).toMatchObject({
        summary: ["Sair antes do vencimento."],
        exitRules: [{ rule: { kind: "days_before_expiry" } }],
        roll: { applies: "não" },
      });
    } finally {
      await executed.remove();
      await foreign.remove();
    }
  });

  it("names a held operation's legs as at the opening after a split", async () => {
    currentUser = owner;
    const exDate = tradedAgo(2);
    await getDb()
      .insert(corporateActionFactors)
      .values({
        ticker: UNDERLYING,
        exDate,
        asOf: new Date(`${exDate}T13:00:00.000Z`),
        factor: "0.50000000",
      });
    try {
      const { facts: read } = await facts("read_operation", subjects.held, {});

      expect(read.legs).toEqual([
        {
          role: "call",
          side: "buy",
          ticker: CALL_LOW,
          quantityAtOpening: "100",
          entryPriceAtOpening: "R$ 1,20",
        },
        {
          role: "call",
          side: "sell",
          ticker: CALL_HIGH,
          quantityAtOpening: "100",
          entryPriceAtOpening: "R$ 0,60",
        },
      ]);
      expect(read).toMatchObject({ pricing: { legs: [{ quantity: "200" }, { quantity: "200" }] } });
    } finally {
      await getDb()
        .delete(corporateActionFactors)
        .where(eq(corporateActionFactors.ticker, UNDERLYING));
    }
  });

  it("names the risk limits a priced operation breaches", async () => {
    currentUser = owner;

    const { facts: read } = await facts("read_operation", subjects.held, {});
    const { facts: compared } = await facts("compare_operation", subjects.held, VARIATION);

    const breaching = {
      pricing: { limitBreaches: expect.arrayContaining(["maxPremiumBought"]) as string[] },
    };
    expect(read).toMatchObject(breaching);
    expect(compared).toMatchObject({ current: breaching, variation: breaching });
  });

  it("answers an error, never a throw, for a suggestion it can no longer price", async () => {
    currentUser = owner;
    const series = await getDb()
      .select()
      .from(optionSeries)
      .where(eq(optionSeries.ticker, CALL_LOW));
    await getDb().delete(optionSeries).where(eq(optionSeries.ticker, CALL_LOW));
    try {
      const outcome = await run("read_operation", subjects.suggestion, {});

      expect(outcome).toMatchObject({ ok: false });
    } finally {
      await getDb().insert(optionSeries).values(series);
    }
  });
});

describe("compare_operation", () => {
  it("prices both at the same prices and subtracts in centavos", async () => {
    currentUser = owner;

    const { outcome, facts: compared } = await facts("compare_operation", subjects.held, {
      ...VARIATION,
      prices: [spot],
    });

    const side = (value: unknown) => value as { prices: { ticker: string; price: string }[] };
    const low = (value: unknown) => side(value).prices.find((price) => price.ticker === CALL_LOW);
    expect(low(compared.current)).toEqual(low(compared.variation));
    expect(compared).toMatchObject({
      current: { structure: "Trava de alta com calls" },
      difference: { maxGain: null },
    });
    expect(compared.difference).toHaveProperty(
      "netPremium",
      expect.stringMatching(/R\$/) as string,
    );
    expect(outcome.assumedPrices.map((price) => price.ticker)).toEqual([
      UNDERLYING,
      CALL_LOW,
      CALL_HIGH,
    ]);
  });

  it("asks for the other prices when the current side is only partly typed", async () => {
    currentUser = owner;

    const outcome = await run("compare_operation", subjects.held, {
      ...VARIATION,
      prices: [{ ticker: CALL_LOW, price: "2" }],
    });

    expect(outcome).toEqual({ ok: false, error: PARTIAL });
  });

  it("asks for the other prices when the variation adds a leg that was not typed", async () => {
    currentUser = owner;

    const outcome = await run("compare_operation", subjects.draft, {
      legs: [{ side: "buy", ticker: UNDERLYING, quantity: 100 }],
      prices: [
        { ticker: CALL_LOW, price: "2" },
        { ticker: CALL_HIGH, price: "0,90" },
      ],
    });

    expect(outcome).toEqual({ ok: false, error: PARTIAL });
  });

  it("refuses a leg that is not of the operation's underlying", async () => {
    currentUser = owner;

    const outcome = await run("compare_operation", subjects.held, {
      legs: [{ side: "buy", ticker: "VALE3", quantity: 100 }],
    });

    expect(outcome).toMatchObject({ ok: false });
  });
});

describe("isolation", () => {
  it.each(["held", "rolled", "contemplated"] as const)(
    "another user's %s operation is gone to both tools, with no figure",
    async (which) => {
      currentUser = stranger;

      for (const [name, input] of [
        ["read_operation", {}],
        ["compare_operation", VARIATION],
      ] as const) {
        const outcome = await run(name, subjects[which], input);

        expect(outcome).toEqual({ ok: false, error: "The operation is no longer there." });
      }
    },
  );

  it("price_structure never carries another user's plan, ids or limits", async () => {
    currentUser = stranger;

    await facts("price_structure", subjects.contemplated, {
      underlying: UNDERLYING,
      legs: [{ side: "buy", ticker: CALL_LOW, quantity: 100 }],
    });
  });
});
