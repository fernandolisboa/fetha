import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";

import { cashCentavos, holdingsFromFills } from "./bookkeeping";
import { startingCashFor } from "./portfolio-capital";
import {
  PortfolioRepository,
  type FillRecord,
  type NewFill,
  type PlanFromFills,
} from "./portfolio-repository";
import { MAX_ACTIVE_PAPER_PORTFOLIOS, PortfoliosRepository } from "./portfolios-repository";
import { fills, portfolios } from "./schema";

const createdEmails: string[] = [];

afterEach(async () => {
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
});

async function insertUser(label: string): Promise<{ id: string }> {
  const email = `fetha-portfolios-${label}-${crypto.randomUUID()}@example.com`;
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
    .returning({ id: user.id });
  if (!row) throw new Error("failed to insert test user");
  return row;
}

function stockFill(overrides: Partial<NewFill> = {}): NewFill {
  return {
    ticker: tickerSchema.parse("PETR4"),
    assetClass: "stock",
    side: "buy",
    quantity: 100,
    price: decimalStringSchema.parse("30.5"),
    session: sessionDateSchema.parse("2026-09-15"),
    costsCentavos: 0,
    expiry: null,
    source: "manual",
    importKey: null,
    ...overrides,
  };
}

const openPlan: PlanFromFills = (planned: FillRecord[]) => ({
  ok: true,
  state: {
    underlying: tickerSchema.parse("PETR4"),
    expiry: null,
    openedAt: planned[0]?.session ?? sessionDateSchema.parse("2026-09-15"),
    status: "open",
    closedAt: null,
  },
});

describe("PortfoliosRepository", () => {
  it("keeps exactly one real portfolio per user, however often it is asked for", async () => {
    const db = getDb();
    const owner = await insertUser("real-once");
    const repository = new PortfoliosRepository(db, owner);

    const [first, second] = await Promise.all([repository.real(), repository.real()]);
    expect(first.id).toBe(second.id);
    expect(first).toMatchObject({ kind: "real", startingCashCentavos: null, archivedAt: null });
    await expect(
      db.insert(portfolios).values({ userId: owner.id, kind: "real", name: "Outra" }),
    ).rejects.toThrow();
    expect(
      await db
        .select({ id: portfolios.id })
        .from(portfolios)
        .where(and(eq(portfolios.userId, owner.id), eq(portfolios.kind, "real"))),
    ).toHaveLength(1);
  });

  it("lists the real portfolio first, then paper ones by creation", async () => {
    const db = getDb();
    const owner = await insertUser("list");
    const first = await paperPortfolio(db, owner, "Primeira");
    const second = await paperPortfolio(db, owner, "Segunda");
    const real = await realPortfolio(db, owner);

    expect((await new PortfoliosRepository(db, owner).list()).map((ref) => ref.id)).toEqual([
      real.id,
      first.id,
      second.id,
    ]);
  });

  it(`caps active paper portfolios at ${String(MAX_ACTIVE_PAPER_PORTFOLIOS)}, archived ones excluded`, async () => {
    const db = getDb();
    const owner = await insertUser("cap");
    const repository = new PortfoliosRepository(db, owner);
    const created = await Promise.all(
      Array.from({ length: MAX_ACTIVE_PAPER_PORTFOLIOS + 2 }, (_, index) =>
        repository.createPaper({ name: `P${String(index)}`, startingCashCentavos: 100_000 }),
      ),
    );
    expect(created.filter((result) => result.ok)).toHaveLength(MAX_ACTIVE_PAPER_PORTFOLIOS);
    expect(created.filter((result) => !result.ok)).toEqual([
      { ok: false, reason: "cap_reached" },
      { ok: false, reason: "cap_reached" },
    ]);

    const [oldest] = created.flatMap((result) => (result.ok ? [result.portfolio] : []));
    if (!oldest) throw new Error("fixture setup failed");
    expect(await repository.archive(oldest)).toEqual({ ok: true });
    const replacement = await repository.createPaper({ name: "Nova", startingCashCentavos: 1 });
    expect(replacement.ok).toBe(true);
    expect(await repository.restore(oldest)).toEqual({ ok: false, reason: "cap_reached" });
  });

  it("never renames, archives or deletes the real portfolio", async () => {
    const db = getDb();
    const owner = await insertUser("real-fixed");
    const repository = new PortfoliosRepository(db, owner);
    const real = await repository.real();

    expect(await repository.rename(real, "Outro nome")).toEqual({ ok: false, reason: "not_found" });
    expect(await repository.archive(real)).toEqual({ ok: false, reason: "not_found" });
    expect(await db.transaction((tx) => repository.deletePaper(real, tx))).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await repository.resolve(real.id)).toMatchObject({ name: "Real", archivedAt: null });
  });

  it("refuses a paper portfolio without positive starting cash at the database", async () => {
    const db = getDb();
    const owner = await insertUser("cash-check");
    await expect(
      db.insert(portfolios).values({ userId: owner.id, kind: "paper", name: "Sem caixa" }),
    ).rejects.toThrow();
    await expect(
      db
        .insert(portfolios)
        .values({ userId: owner.id, kind: "paper", name: "Zero", startingCashCentavos: 0 }),
    ).rejects.toThrow();
  });
});

describe("PortfoliosRepository isolation", () => {
  it("user A cannot resolve, rename, archive, restore or delete user B's portfolios", async () => {
    const db = getDb();
    const [a, b] = await Promise.all([insertUser("iso-a"), insertUser("iso-b")]);
    const bPaper = await paperPortfolio(db, b, "Do B");
    const bReal = await realPortfolio(db, b);
    const repositoryA = new PortfoliosRepository(db, a);

    expect(await repositoryA.resolve(bPaper.id)).toBeNull();
    expect(await repositoryA.resolve(bReal.id)).toBeNull();
    expect(await repositoryA.rename(bPaper, "Roubada")).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect(await repositoryA.archive(bPaper)).toEqual({ ok: false, reason: "not_found" });
    expect(await repositoryA.restore(bPaper)).toEqual({ ok: false, reason: "not_found" });
    expect(await db.transaction((tx) => repositoryA.lockPaperOperationIds(bPaper, tx))).toEqual([]);
    expect(await db.transaction((tx) => repositoryA.deletePaper(bPaper, tx))).toEqual({
      ok: false,
      reason: "not_found",
    });
    expect((await repositoryA.list()).map((ref) => ref.id)).not.toContain(bPaper.id);
    expect(await new PortfoliosRepository(db, b).resolve(bPaper.id)).toMatchObject({
      name: "Do B",
      archivedAt: null,
    });
  });

  it("user B's operations do not count as user A having one", async () => {
    const db = getDb();
    const [a, b] = await Promise.all([insertUser("any-a"), insertUser("any-b")]);
    const ledger = new PortfolioRepository(db, b, await paperPortfolio(db, b));
    await ledger.insertFills([stockFill({ source: "paper" })]);
    const fillIds = (await ledger.listFills()).map((fill) => fill.id);
    expect(await ledger.group(null, fillIds, openPlan)).toMatchObject({ ok: true });

    expect(await new PortfoliosRepository(db, a).hasAnyOperation()).toBe(false);
    expect(await new PortfoliosRepository(db, b).hasAnyOperation()).toBe(true);
  });

  it("user A's ledger repository cannot read or write through user B's portfolio", async () => {
    const db = getDb();
    const [a, b] = await Promise.all([insertUser("ledger-a"), insertUser("ledger-b")]);
    const bPaper = await paperPortfolio(db, b);
    const bLedger = new PortfolioRepository(db, b, bPaper);
    await bLedger.insertFills([stockFill({ source: "paper" })]);

    // A forged ref, as if a caller skipped `resolve`: every query is also scoped by A's user id.
    const forged = new PortfolioRepository(db, a, bPaper);
    expect(await forged.listFills()).toEqual([]);
    await expect(forged.insertFills([stockFill({ source: "paper" })])).rejects.toThrow();
    expect(await bLedger.listFills()).toHaveLength(1);
    expect(await db.select().from(fills).where(eq(fills.userId, a.id))).toEqual([]);
  });
});

describe("a fill and its operation share a portfolio", () => {
  it("refuses to group a real fill into a paper operation of the same user", async () => {
    const db = getDb();
    const owner = await insertUser("cross-portfolio");
    const real = new PortfolioRepository(db, owner, await realPortfolio(db, owner));
    const paperRef = await paperPortfolio(db, owner);
    const paper = new PortfolioRepository(db, owner, paperRef);

    await paper.insertFills([stockFill({ source: "paper" })]);
    const [paperFill] = await paper.listFills();
    if (!paperFill) throw new Error("fixture setup failed");
    const grouped = await paper.group(null, [paperFill.id], openPlan);
    if (!grouped.ok) throw new Error(grouped.reason);

    await real.insertFills([stockFill({ session: sessionDateSchema.parse("2026-09-16") })]);
    const [realFill] = await real.listFills();
    if (!realFill) throw new Error("fixture setup failed");

    expect(await real.group(grouped.operationId, [realFill.id], openPlan)).toEqual({
      ok: false,
      reason: "operation_unavailable",
    });
    expect(await paper.group(grouped.operationId, [realFill.id], openPlan)).toEqual({
      ok: false,
      reason: "fills_unavailable",
    });
    await expect(
      db.update(fills).set({ operationId: grouped.operationId }).where(eq(fills.id, realFill.id)),
    ).rejects.toThrow();
    expect((await real.listFills())[0]?.operationId).toBeNull();
  });
});

describe("bookkeeping per portfolio", () => {
  const fillArbitrary = fc.record({
    ticker: fc.constantFrom("PETR4", "VALE3", "BBAS3"),
    side: fc.constantFrom("buy" as const, "sell" as const),
    quantity: fc.integer({ min: 1, max: 5_000 }),
    price: fc.integer({ min: 1, max: 999_999 }).map((cents) => (cents / 100).toFixed(2)),
    costsCentavos: fc.integer({ min: 0, max: 50_000 }),
    day: fc.integer({ min: 1, max: 28 }),
  });

  it("fills written to portfolio X never change portfolio Y's positions or cash", async () => {
    const db = getDb();
    const owner = await insertUser("property");
    const portfolioY = await paperPortfolio(db, owner, "Y", 50_000_000);
    const y = new PortfolioRepository(db, owner, portfolioY);
    await y.insertFills([stockFill({ source: "paper" })]);
    const others = [
      new PortfolioRepository(db, owner, await realPortfolio(db, owner)),
      new PortfolioRepository(db, owner, await paperPortfolio(db, owner, "X", 1_000_000)),
    ];

    const snapshot = async () => {
      const ledger = await y.listFills();
      return {
        holdings: holdingsFromFills(ledger),
        cash: cashCentavos(startingCashFor(portfolioY, null), ledger),
      };
    };
    const before = await snapshot();

    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: others.length - 1 }),
        fc.array(fillArbitrary, { minLength: 1, maxLength: 6 }),
        async (target, generated) => {
          await others[target]?.insertFills(
            generated.map((fill) =>
              stockFill({
                ticker: tickerSchema.parse(fill.ticker),
                side: fill.side,
                quantity: fill.quantity,
                price: decimalStringSchema.parse(fill.price),
                costsCentavos: fill.costsCentavos,
                session: sessionDateSchema.parse(`2026-09-${String(fill.day).padStart(2, "0")}`),
                source: target === 0 ? "manual" : "paper",
              }),
            ),
          );
          expect(await snapshot()).toEqual(before);
        },
      ),
      { numRuns: 15 },
    );
  });
});
