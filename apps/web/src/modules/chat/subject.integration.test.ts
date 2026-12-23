import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

let sessionUser: { id: string; email: string; emailVerified: boolean } | null = null;
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("@/modules/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/auth/session")>()),
  requireUser: () => Promise.resolve(sessionUser),
  forCurrentUser: <T>(db: unknown, Repository: new (db: unknown, user: unknown) => T) =>
    Promise.resolve(new Repository(db, sessionUser)),
}));

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { addStockFill, seedStockOperation } from "@/db/test/held-operation";
import { seedSuggestion } from "@/db/test/suggestion";
import { user } from "@/modules/auth/schema";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertTradingSessions } from "@/modules/market-data/repositories/calendar-repository";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { upsertExchangeRates } from "@/modules/market-data/repositories/exchange-rate-repository";
import {
  candles,
  exchangeRates,
  ingestionRuns,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";
import { OperationsRepository } from "@/modules/portfolio";

import { readChatSubject } from "./subject";
import type { ChatSubject } from "./types";

const tag = crypto.randomUUID().slice(0, 4).toUpperCase();
const UNDERLYING = tickerSchema.parse(`ZCS${tag}3`);
const OPTION = tickerSchema.parse(`ZCS${tag}A30`);
const NOW = new Date("2026-12-22T15:00:00Z");
// The calendar's newest closed session has no prices yet; the one before it has.
const [INGESTED, CLOSED_TODAY] = ["2099-12-21", "2099-12-22"] as const;
const EVENING = new Date(`${CLOSED_TODAY}T21:00:00.000Z`);

beforeAll(async () => {
  await upsertTradingSessions(
    getDb(),
    [INGESTED, CLOSED_TODAY].map((date) => ({
      date,
      open: `${date}T13:00:00.000Z`,
      close: `${date}T20:00:00.000Z`,
    })),
  );
  await getDb().insert(ingestionRuns).values({
    source: "cotahist",
    session: INGESTED,
    status: "succeeded",
    startedAt: new Date(),
  });
  await upsertDailyCandles(getDb(), "2026-09-24", new Date("2026-09-24T20:00:00.000Z"), [
    cotahistStockRowSchema.parse({
      kind: "stock",
      session: "2026-09-24",
      ticker: UNDERLYING,
      open: "30.00",
      high: "31.00",
      low: "29.00",
      average: "30.00",
      close: "30.00",
      trades: 1,
      tradedQuantity: 100,
    }),
  ]);
  await getDb()
    .insert(optionSeries)
    .values({
      isin: `ISIN-${OPTION}`,
      ticker: OPTION,
      underlying: UNDERLYING,
      right: "call",
      strike: "30.00000000",
      expiry: "2027-01-15",
      style: "european",
      asOf: new Date("2026-09-24T13:00:00.000Z"),
    });
});

afterAll(async () => {
  await getDb().delete(ingestionRuns).where(eq(ingestionRuns.session, INGESTED));
  await getDb()
    .delete(tradingSessions)
    .where(inArray(tradingSessions.date, [INGESTED, CLOSED_TODAY]));
  await getDb().delete(optionSeries).where(eq(optionSeries.ticker, OPTION));
  await getDb().delete(candles).where(eq(candles.ticker, UNDERLYING));
});

describe("readChatSubject", () => {
  it("reads an asset with the market's newest ingested session, not its own candle's", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "asset", ticker: UNDERLYING }, NOW),
    ).resolves.toEqual({
      subject: { kind: "asset", ticker: UNDERLYING },
      facts: { kind: "asset", ticker: UNDERLYING, underlying: UNDERLYING },
      state: null,
      newestClose: INGESTED,
    });
  });

  it("does not name a session closed today whose prices are not in", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "asset", ticker: UNDERLYING }, EVENING),
    ).resolves.toMatchObject({ newestClose: INGESTED });
  });

  it("reads an option series with the same market session", async () => {
    await expect(
      readChatSubject(getDb(), { kind: "option", ticker: OPTION }, NOW),
    ).resolves.toEqual({
      subject: { kind: "option", ticker: OPTION },
      facts: { kind: "option", ticker: OPTION, underlying: UNDERLYING },
      state: null,
      newestClose: INGESTED,
    });
  });

  it.each([
    ["an option ticker asked as an asset", "asset", OPTION],
    ["an asset ticker asked as an option", "option", UNDERLYING],
  ] as const)("answers null for %s", async (_name, kind, ticker) => {
    await expect(readChatSubject(getDb(), { kind, ticker }, NOW)).resolves.toBeNull();
  });
});

describe("readChatSubject on an exchange rate", () => {
  // Later than any rate another file seeds, so it is the newest one.
  const DATE = "2099-12-21";
  const put = (rate: string) =>
    upsertExchangeRates(getDb(), [
      {
        pair: "USDBRL",
        date: sessionDateSchema.parse(DATE),
        asOf: `${DATE}T16:00:00.000Z` as never,
        rate: decimalStringSchema.parse(rate),
      },
    ]);
  const read = () => readChatSubject(getDb(), { kind: "exchange_rate", ticker: "USDBRL" }, NOW);

  afterAll(async () => {
    await getDb()
      .delete(exchangeRates)
      .where(and(eq(exchangeRates.pair, "USDBRL"), eq(exchangeRates.date, DATE)));
  });

  it("keeps the newest rate as its state, which a revision changes", async () => {
    await put("5.4321");
    const first = await read();
    expect(first).toMatchObject({
      subject: { kind: "exchange_rate", ticker: "USDBRL" },
      facts: { kind: "exchange_rate", ticker: "USDBRL", underlying: "USDBRL" },
      newestClose: INGESTED,
    });
    expect(first?.state).toContain(DATE);

    await put("5.5000");
    expect((await read())?.state).not.toBe(first?.state);
  });
});

const createdEmails: string[] = [];

async function insertUser() {
  const email = `fetha-chat-subject-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const id = crypto.randomUUID();
  await getDb().insert(user).values({ id, name: "Chat", email, emailVerified: true });
  return { id, email, emailVerified: true };
}

async function operationsOfNewUser() {
  const owner = await insertUser();
  const held = await seedStockOperation(getDb(), owner, UNDERLYING, [
    {
      side: "buy",
      quantity: 100,
      price: "30.00",
      session: sessionDateSchema.parse("2026-09-24"),
    },
  ]);
  const contemplated = await new OperationsRepository(getDb(), owner).save({
    structureId: "stock",
    underlying: UNDERLYING,
    legs: [{ role: "stock", side: "buy", ticker: UNDERLYING, quantity: 100 }] as never,
    session: "2026-09-24",
    netPremiumCentavos: -300_000 as never,
    maxLossCentavos: null,
    maxGainCentavos: null,
    breachedLimits: [],
  });
  return { owner, heldId: held.operationId, contemplatedId: contemplated.id };
}

const draft = (legs: unknown[], ticker: string = UNDERLYING): ChatSubject => ({
  kind: "draft_operation",
  ticker,
  draft: { legs: legs as never, recipeId: null },
});
const stockLeg = { role: "stock", side: "buy", ticker: UNDERLYING, quantity: 100 };
const callLeg = { role: "call", side: "sell", ticker: OPTION, quantity: 100 };

describe("readChatSubject on an operation", () => {
  afterEach(async () => {
    sessionUser = null;
    for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
  });

  it.each(["held_operation", "contemplated_operation"] as const)(
    "reads the user's own %s with the underlying the server holds, not the one sent",
    async (kind) => {
      const mine = await operationsOfNewUser();
      sessionUser = mine.owner;
      const id = kind === "held_operation" ? mine.heldId : mine.contemplatedId;
      await expect(readChatSubject(getDb(), { kind, ticker: "XXXX3", id }, NOW)).resolves.toEqual({
        subject: { kind, ticker: UNDERLYING, id },
        facts: { kind, ticker: null, underlying: UNDERLYING },
        state: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
        newestClose: INGESTED,
      });
    },
  );

  it.each(["held_operation", "contemplated_operation"] as const)(
    "answers null to user A for user B's %s",
    async (kind) => {
      const theirs = await operationsOfNewUser();
      sessionUser = await insertUser();
      const id = kind === "held_operation" ? theirs.heldId : theirs.contemplatedId;
      await expect(
        readChatSubject(getDb(), { kind, ticker: UNDERLYING, id }, NOW),
      ).resolves.toBeNull();
    },
  );

  it.each(["held_operation", "contemplated_operation", "suggestion"] as const)(
    "answers null, without throwing, for a %s id that names nothing",
    async (kind) => {
      sessionUser = await insertUser();
      for (const id of ["nothing", "'; drop table users; --", "a\u0000"]) {
        await expect(
          readChatSubject(getDb(), { kind, ticker: UNDERLYING, id }, NOW),
        ).resolves.toBeNull();
      }
    },
  );

  const stateOf = async (subject: ChatSubject) =>
    (await readChatSubject(getDb(), subject, NOW))?.state;

  it("gives a draft a state that follows its legs and its recipe, not their order", async () => {
    const state = await stateOf(draft([stockLeg, callLeg]));
    await expect(stateOf(draft([callLeg, stockLeg]))).resolves.toBe(state);
    for (const changed of [
      draft([stockLeg]),
      draft([stockLeg, { ...callLeg, quantity: 200 }]),
      draft([stockLeg, { ...callLeg, side: "buy" }]),
      {
        kind: "draft_operation" as const,
        ticker: UNDERLYING,
        draft: { legs: [stockLeg, callLeg] as never, recipeId: "recipe-1" },
      },
    ]) {
      await expect(stateOf(changed)).resolves.not.toBe(state);
    }
  });

  it("changes a held operation's state when it is partly closed", async () => {
    const mine = await operationsOfNewUser();
    sessionUser = mine.owner;
    const subject = {
      kind: "held_operation",
      ticker: UNDERLYING,
      id: mine.heldId,
    } as const;
    const state = await stateOf(subject);
    await expect(stateOf(subject)).resolves.toBe(state);
    await addStockFill(getDb(), mine.owner, mine.heldId, UNDERLYING, {
      side: "sell",
      quantity: 40,
      price: "31.00",
      session: sessionDateSchema.parse("2026-09-24"),
    });
    await expect(stateOf(subject)).resolves.not.toBe(state);
  });

  it("reads a suggestion, which every user may", async () => {
    const underlying = tickerSchema.parse(`ZSG${tag}3`);
    const seeded = await seedSuggestion(getDb(), underlying);
    sessionUser = await insertUser();
    try {
      await expect(
        readChatSubject(getDb(), { kind: "suggestion", ticker: underlying, id: seeded.id }, NOW),
      ).resolves.toMatchObject({ facts: { kind: "suggestion", underlying } });
    } finally {
      await seeded.cleanup();
    }
  });

  it("reads a draft of the underlying and its listed series", async () => {
    await expect(readChatSubject(getDb(), draft([stockLeg, callLeg]), NOW)).resolves.toMatchObject({
      subject: draft([stockLeg, callLeg]),
      facts: { kind: "draft_operation", ticker: null, underlying: UNDERLYING },
    });
  });

  it.each([
    ["no legs", draft([])],
    ["a series under the wrong role", draft([{ ...callLeg, role: "put" }])],
    ["the underlying as an option", draft([{ ...stockLeg, role: "call" }])],
    ["a ticker that is not a series of it", draft([{ ...callLeg, ticker: "PETRA40" }])],
    ["an unknown underlying", draft([{ ...stockLeg, ticker: "ZZZZ9" }], "ZZZZ9")],
  ])("answers null for a draft with %s", async (_name, subject) => {
    await expect(readChatSubject(getDb(), subject, NOW)).resolves.toBeNull();
  });
});
