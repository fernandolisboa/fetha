import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { decimalStringSchema } from "@fetha/contracts";

import { getDb, type Database } from "@/db/client";
import { sheetOfPurchases } from "@/db/test/b3-sheet";
import { deleteTestUser } from "@/db/test/cleanup";
import { importedFill } from "@/db/test/imported-fill";
import {
  afterCloseOf,
  randomUnderlying,
  seedPaperMarket,
  type PaperMarket,
} from "@/db/test/paper-market";
import { paperPortfolio, realLedger, realPortfolio } from "@/db/test/portfolio";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import { accessLog } from "@/modules/audit/schema";
import type { CurrentUser } from "@/modules/auth";
import { user } from "@/modules/auth/schema";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { candles } from "@/modules/market-data/schema";

import { PortfolioRepository } from "./portfolio-repository";
import type { RepeatAnswers } from "./repeat-answers";
import { fillImportLinks, fills } from "./schema";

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

vi.mock("@/modules/market-data", async () => {
  const actual =
    await vi.importActual<typeof import("@/modules/market-data")>("@/modules/market-data");
  return {
    ...actual,
    tradingSessionForDate: (_db: unknown, date: string) =>
      Promise.resolve({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      }),
  };
});

const { deleteFillAction, groupFillsAction, importFillsAction, recordFillAction } =
  await import("./portfolio-actions");

const SESSION = "2026-09-15";
const createdEmails: string[] = [];
const paperMarkets: PaperMarket[] = [];
let ticker = "";

beforeEach(async () => {
  ticker = `ZR${crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}3`;
  await upsertDailyCandles(getDb(), SESSION, new Date(`${SESSION}T20:00:00.000Z`), [
    cotahistStockRowSchema.parse({
      kind: "stock",
      session: SESSION,
      ticker,
      open: "30.000000",
      high: "31.000000",
      low: "29.000000",
      average: "30.000000",
      close: "30.000000",
      trades: 100,
      tradedQuantity: 10000,
    }),
  ]);
});

afterEach(async () => {
  currentUser = null;
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(getDb(), email);
  }
  for (const market of paperMarkets.splice(0)) {
    await market.cleanup();
  }
  await getDb().delete(candles).where(eq(candles.ticker, ticker));
});

async function signIn(label: string): Promise<CurrentUser> {
  const email = `fetha-record-repeats-${label}-${crypto.randomUUID()}@example.com`;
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
  return row;
}

async function record(quantity = 100, repeats?: RepeatAnswers, price = "30,60") {
  if (!currentUser) throw new Error("test setup: no session");
  return recordFillAction({
    portfolioId: (await realPortfolio(getDb(), currentUser)).id,
    ticker,
    side: "buy",
    quantity: String(quantity),
    price,
    session: SESSION,
    costs: "4,90",
    ...(repeats ? { repeats } : {}),
  });
}

async function review(quantity = 100, repeats?: RepeatAnswers) {
  const result = await record(quantity, repeats);
  if (result.status !== "review") throw new Error(`expected a review, got ${result.status}`);
  return result;
}

function importFile(file: File) {
  const form = new FormData();
  form.set("file", file);
  return importFillsAction(form);
}

async function importPurchases(...purchases: [number, number][]) {
  const result = await importFile(sheetOfPurchases(ticker, ...purchases));
  expect(result.status).toBe("ok");
}

async function ledger(owner: CurrentUser) {
  return (await (await realLedger(getDb(), owner)).listFills()).filter(
    (fill) => fill.ticker === ticker,
  );
}

function links(owner: CurrentUser) {
  return getDb().select().from(fillImportLinks).where(eq(fillImportLinks.userId, owner.id));
}

function portfolioReads(owner: CurrentUser) {
  return getDb()
    .select({ id: accessLog.id })
    .from(accessLog)
    .where(and(eq(accessLog.userId, owner.id), eq(accessLog.event, "portfolio_read")));
}

async function group(owner: CurrentUser, fillIds: string[]) {
  const portfolioId = (await realPortfolio(getDb(), owner)).id;
  expect(await groupFillsAction({ portfolioId, fillIds, operationId: null })).toEqual({
    status: "ok",
  });
}

const same = (asked: { basis: string }): RepeatAnswers => ({ basis: asked.basis, different: [] });

describe("recording by hand a trade already imported", () => {
  it("asks first, keeps one fill with the typed price and costs, and the row stays known", async () => {
    const owner = await signIn("same");
    await importPurchases([100, 30.5]);

    const first = await record();
    expect.soft(first.status).toBe("review");
    expect(await ledger(owner)).toHaveLength(1);
    if (first.status !== "review") return;
    expect(first.changed).toBe(false);
    expect(first.repeats).toMatchObject([
      {
        stored: [{ quantity: 100, price: "30.500000", costsCentavos: 0, date: SESSION }],
        incoming: [{ quantity: 100, price: "30.6" }],
        operations: [],
      },
    ]);

    expect(await record(100, same(first))).toEqual({ status: "ok" });
    const after = await ledger(owner);
    expect(after).toMatchObject([{ source: "manual", price: "30.600000", costsCentavos: 490 }]);
    expect(await links(owner)).toMatchObject([{ fillId: after[0]?.id }]);
    expect(await importFile(sheetOfPurchases(ticker, [100, 30.5]))).toMatchObject({
      status: "ok",
      inserted: 0,
      matched: 0,
      alreadyImported: 1,
    });
    expect(await ledger(owner)).toHaveLength(1);
  });

  it("keeps both when the user says they are two trades", async () => {
    const owner = await signIn("different");
    await importPurchases([100, 30.5]);
    const asked = await review();

    expect(
      await record(100, { basis: asked.basis, different: asked.repeats.map(({ id }) => id) }),
    ).toEqual({ status: "ok" });
    expect((await ledger(owner)).map((fill) => fill.source).sort()).toEqual([
      "b3_import",
      "manual",
    ]);
    expect(await links(owner)).toEqual([]);
  });

  it("asks nothing when no imported fill looks like it", async () => {
    const owner = await signIn("no-repeat");
    await importPurchases([70, 30.5]);

    expect(await record(100)).toEqual({ status: "ok" });
    expect(await ledger(owner)).toHaveLength(2);
    expect(await portfolioReads(owner)).toHaveLength(0);
  });

  it("replaces two rows B3 split with the one fill typed", async () => {
    const owner = await signIn("split");
    await importPurchases([60, 30.5], [40, 30.52]);

    const asked = await review();
    expect(asked.repeats[0]?.stored).toHaveLength(2);
    expect(await record(100, same(asked))).toEqual({ status: "ok" });
    expect(await ledger(owner)).toMatchObject([{ source: "manual", quantity: 100 }]);
    expect(await links(owner)).toHaveLength(2);
    expect(await importFile(sheetOfPurchases(ticker, [60, 30.5], [40, 30.52]))).toMatchObject({
      inserted: 0,
      alreadyImported: 2,
    });
  });

  it("asks again, saying the list changed, when the portfolio changed meanwhile", async () => {
    const owner = await signIn("stale");
    await importPurchases([100, 30.5]);
    const first = await review();
    const [fill] = await ledger(owner);
    await getDb()
      .update(fills)
      .set({ costsCentavos: 1 })
      .where(eq(fills.id, fill?.id ?? ""));

    const again = await review(100, same(first));
    expect(again.changed).toBe(true);
    expect(again.basis).not.toBe(first.basis);
    expect(await ledger(owner)).toHaveLength(1);
  });

  it("asks again when what is being recorded is not what was reviewed", async () => {
    const owner = await signIn("stale-typed");
    await importPurchases([100, 30.5]);
    const first = await review();

    const again = await record(100, same(first), "30,70");
    expect(again).toMatchObject({ status: "review", changed: true });
    expect(await ledger(owner)).toMatchObject([{ source: "b3_import" }]);
  });

  it("writes nothing for an answer about fills that are gone, then records on the next send", async () => {
    const owner = await signIn("gone");
    await importPurchases([100, 30.5]);
    const asked = await review();
    const portfolioId = (await realPortfolio(getDb(), owner)).id;
    const [fill] = await ledger(owner);
    await deleteFillAction({ portfolioId, id: fill?.id ?? "" });

    expect(await record(100, same(asked))).toMatchObject({
      status: "review",
      repeats: [],
      changed: true,
    });
    expect(await ledger(owner)).toEqual([]);
    expect(await record()).toEqual({ status: "ok" });
    expect(await ledger(owner)).toHaveLength(1);
  });

  it("refuses malformed answers and answers about repeats that do not exist", async () => {
    const owner = await signIn("malformed");
    await importPurchases([100, 30.5]);
    const asked = await review();
    const refused = { status: "error", error: "invalid_input" };

    expect(await record(100, { basis: "short", different: [] })).toEqual(refused);
    expect(await record(100, { basis: asked.basis, different: ["0".repeat(64)] })).toEqual(refused);
    expect(await ledger(owner)).toMatchObject([{ source: "b3_import" }]);
  });

  it("leaves a grouped imported fill where it is and records nothing", async () => {
    const owner = await signIn("grouped");
    await importPurchases([100, 30.5]);
    const [stored] = await ledger(owner);
    await group(owner, [stored?.id ?? ""]);
    const before = await ledger(owner);

    const asked = await review();
    expect(asked.repeats[0]?.operations).toMatchObject([
      { id: before[0]?.operationId, underlying: ticker, openedAt: SESSION },
    ]);
    expect(await record(100, same(asked))).toEqual({ status: "ok" });
    expect(await ledger(owner)).toEqual(before);
    expect(await links(owner)).toEqual([]);
  });

  it("matches the ungrouped one of two identical imported trades", async () => {
    const owner = await signIn("grouped-and-not");
    await importPurchases([100, 30.5], [100, 30.5]);
    const [grouped, ungrouped] = await ledger(owner);
    await group(owner, [grouped?.id ?? ""]);

    const asked = await review();
    expect(asked.repeats[0]?.operations).toEqual([]);
    expect(await record(100, same(asked))).toEqual({ status: "ok" });
    const after = await ledger(owner);
    expect(after.map((fill) => fill.id)).toContain(grouped?.id);
    expect(after.map((fill) => fill.id)).not.toContain(ungrouped?.id);
    expect(after).toHaveLength(2);
  });

  it("never asks in a paper portfolio", async () => {
    const owner = await signIn("paper");
    const paper = await paperPortfolio(getDb(), owner);
    const market = await seedPaperMarket(getDb(), randomUnderlying("P"), () => []);
    paperMarkets.push(market);
    const session = market.sessions[2] ?? "";
    afterCloseOf(session);
    const repository = new PortfolioRepository(getDb(), owner, paper);
    await repository.insertFills([
      importedFill({
        ticker: market.underlying,
        side: "buy",
        quantity: 100,
        price: "30",
        session,
      }),
    ]);

    expect(
      await recordFillAction({
        portfolioId: paper.id,
        ticker: market.underlying,
        side: "buy",
        quantity: "100",
        price: "30,60",
        session,
        costs: "0,00",
      }),
    ).toEqual({ status: "ok" });
    expect((await repository.listFills()).map((fill) => fill.source).sort()).toEqual([
      "b3_import",
      "paper",
    ]);
    expect(await portfolioReads(owner)).toHaveLength(0);
  });

  it("logs a portfolio read for the review only", async () => {
    const owner = await signIn("access-log");
    await importPurchases([100, 30.5]);
    const asked = await review();
    expect(await portfolioReads(owner)).toHaveLength(1);

    await record(100, same(asked));
    expect(await portfolioReads(owner)).toHaveLength(1);
  });

  it("keeps the row known after the confirmed fill is deleted", async () => {
    const owner = await signIn("delete-confirmed");
    await importPurchases([100, 30.5]);
    await record(100, same(await review()));
    const portfolioId = (await realPortfolio(getDb(), owner)).id;
    const [fill] = await ledger(owner);
    await deleteFillAction({ portfolioId, id: fill?.id ?? "" });

    const again = await importFile(sheetOfPurchases(ticker, [100, 30.5]));
    expect(again).toMatchObject({ inserted: 0 });
    expect(again.status === "ok" && again.deleted).toHaveLength(1);
    expect(await ledger(owner)).toEqual([]);
  });

  it("leaves one trade after a concurrent double submit of the answer", async () => {
    const owner = await signIn("double");
    await importPurchases([100, 30.5]);
    const answers = same(await review());

    const results = await Promise.all([record(100, answers), record(100, answers)]);
    expect(results.map((result) => result.status).sort()).toEqual(["ok", "review"]);
    expect(await ledger(owner)).toMatchObject([{ source: "manual" }]);
  });
});

describe("tenant isolation of recording by hand", () => {
  it("never shows, is blocked by or deletes another user's imported fill, either way", async () => {
    const userA = await signIn("iso-a");
    await importPurchases([100, 30.5]);
    const [aFill] = await ledger(userA);
    await group(userA, [aFill?.id ?? ""]);
    const aBefore = await ledger(userA);

    const userB = await signIn("iso-b");
    expect(await record()).toEqual({ status: "ok" });
    expect(await ledger(userA)).toEqual(aBefore);
    expect(await links(userA)).toEqual([]);

    await getDb()
      .delete(fills)
      .where(and(eq(fills.userId, userB.id), eq(fills.ticker, ticker)));
    await importPurchases([100, 30.5]);
    const bBefore = await ledger(userB);
    expect(bBefore).toHaveLength(1);

    currentUser = userA;
    const asked = await review();
    expect(asked.repeats[0]?.stored).toHaveLength(1);
    await record(100, { basis: asked.basis, different: asked.repeats.map(({ id }) => id) });
    expect(await ledger(userB)).toEqual(bBefore);
    expect(await links(userB)).toEqual([]);
  });

  it("does not take another user's portfolio", async () => {
    const userA = await signIn("iso-portfolio-a");
    const portfolioId = (await realPortfolio(getDb(), userA)).id;
    await signIn("iso-portfolio-b");

    expect(
      await recordFillAction({
        portfolioId,
        ticker,
        side: "buy",
        quantity: "100",
        price: decimalStringSchema.parse("30"),
        session: SESSION,
        costs: "0,00",
      }),
    ).toEqual({ status: "error", error: "not_found" });
  });
});
