import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { decimalStringSchema } from "@fetha/contracts";

import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import {
  CashEntriesRepository,
  NotRealPortfolioError,
  type NewCashEntry,
} from "./cash-entries-repository";
import { cashEntries } from "./schema";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-cash-entries-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Cash Entries Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

function entry(overrides: Partial<NewCashEntry> = {}): NewCashEntry {
  return {
    ticker: "PETR4",
    kind: "dividend",
    creditedOn: "2026-12-10",
    quantity: 100,
    amountPerShare: decimalStringSchema.parse("0.47"),
    amountCentavos: 4700,
    institution: "XP",
    importKey: crypto.randomUUID(),
    ...overrides,
  };
}

describe("CashEntriesRepository", () => {
  it("is idempotent on (userId, importKey): re-inserting the same key inserts nothing", async () => {
    const db = getDb();
    const owner = await newUser("idempotent");
    const repository = new CashEntriesRepository(db, owner, await realPortfolio(db, owner));
    const row = entry();

    expect(await repository.insertMany([row])).toEqual({ inserted: 1 });
    expect(await repository.insertMany([row])).toEqual({ inserted: 0 });
    expect(await repository.list()).toHaveLength(1);
  });

  it("is a no-op on an empty batch", async () => {
    const db = getDb();
    const owner = await newUser("empty");
    expect(
      await new CashEntriesRepository(db, owner, await realPortfolio(db, owner)).insertMany([]),
    ).toEqual({
      inserted: 0,
    });
  });

  it("refuses to insert into a paper portfolio", async () => {
    const db = getDb();
    const owner = await newUser("paper-refused");
    const repository = new CashEntriesRepository(db, owner, await paperPortfolio(db, owner));

    await expect(repository.insertMany([entry()])).rejects.toThrow(NotRealPortfolioError);
    expect(
      await new CashEntriesRepository(db, owner, await realPortfolio(db, owner)).list(),
    ).toEqual([]);
  });
});

describe("CashEntriesRepository isolation", () => {
  it("user A cannot read or write user B's cash entries", async () => {
    const db = getDb();
    const userA = await newUser("a");
    const userB = await newUser("b");
    const portfolioA = await realPortfolio(db, userA);
    const portfolioB = await realPortfolio(db, userB);

    await new CashEntriesRepository(db, userA, portfolioA).insertMany([entry({ ticker: "PETR4" })]);
    await new CashEntriesRepository(db, userB, portfolioB).insertMany([entry({ ticker: "ITUB4" })]);

    const ownA = await new CashEntriesRepository(db, userA, portfolioA).list();
    const ownB = await new CashEntriesRepository(db, userB, portfolioB).list();
    expect(ownA.map((row) => row.ticker)).toEqual(["PETR4"]);
    expect(ownB.map((row) => row.ticker)).toEqual(["ITUB4"]);

    // Even an identical import key never crosses users: the uniqueness is scoped to (userId,
    // importKey), never importKey alone.
    const sharedKey = crypto.randomUUID();
    await new CashEntriesRepository(db, userA, portfolioA).insertMany([
      entry({ importKey: sharedKey }),
    ]);
    const result = await new CashEntriesRepository(db, userB, portfolioB).insertMany([
      entry({ importKey: sharedKey, ticker: "VALE3" }),
    ]);
    expect(result).toEqual({ inserted: 1 });
  });

  it("the database refuses a cash entry pointing at another user's portfolio", async () => {
    const db = getDb();
    const userA = await newUser("fk-a");
    const userB = await newUser("fk-b");
    const portfolioB = await realPortfolio(db, userB);

    await expect(
      db.insert(cashEntries).values({ ...entry(), userId: userA.id, portfolioId: portfolioB.id }),
    ).rejects.toThrow();
    expect(await db.select().from(cashEntries).where(eq(cashEntries.userId, userA.id))).toEqual([]);
  });

  it("deleting the account cascades to its cash entries", async () => {
    const db = getDb();
    const owner = await newUser("cascade");
    await new CashEntriesRepository(db, owner, await realPortfolio(db, owner)).insertMany([
      entry(),
    ]);

    await deleteTestUser(db, owner.email);

    expect(await db.select().from(cashEntries).where(eq(cashEntries.userId, owner.id))).toEqual([]);
  });
});
