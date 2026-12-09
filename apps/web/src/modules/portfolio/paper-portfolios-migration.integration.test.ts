import { afterEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  centavosSchema,
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { seedOperation } from "@/db/test/held-operation";
import { loadMigrationStatements } from "@/db/test/migration-sql";
import { randomUnderlying, seedPaperMarket, type PaperMarket } from "@/db/test/paper-market";
import { realLedger, realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";

import { loadPortfolio, type PortfolioReadModel } from "./portfolio-service";
import { RiskProfileRepository } from "./risk-profile-repository";
import { fills, operations, portfolios } from "./schema";

const createdEmails: string[] = [];
const seededMarkets: PaperMarket[] = [];

afterEach(async () => {
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  for (const market of seededMarkets.splice(0)) {
    await market.cleanup();
  }
});

async function insertUser(): Promise<{ id: string }> {
  const email = `fetha-portfolio-migration-${crypto.randomUUID()}@example.com`;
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

// Everything the Carteira dashboard shows, without the portfolio's own row: the backfill gives
// the user a new real portfolio id, and nothing else may change.
function dashboard(model: PortfolioReadModel) {
  return { ...model, portfolio: undefined };
}

// The statements before the backfill create the table and columns this test keeps; the rest are
// the backfill and the constraints, replayed against rows put back in their 0053 shape.
const BACKFILL_AND_CONSTRAINTS = loadMigrationStatements("0062_paper_portfolios").filter(
  (statement) =>
    !statement.startsWith('CREATE TABLE "portfolios"') &&
    !statement.includes('ALTER TABLE "portfolios"') &&
    !statement.includes('ON "portfolios"') &&
    !statement.includes("ADD COLUMN"),
);

// 0062 rewrites `fills_source_check`; a later migration redefines it again, so replaying 0062
// alone would leave the shared database one migration behind for every test after this one.
const LATER_SOURCE_CHECK = loadMigrationStatements("0065_paper_backdated_fill_source");

const BACK_TO_0053 = [
  'ALTER TABLE "fills" DROP CONSTRAINT "fills_operation_same_portfolio_fk"',
  'ALTER TABLE "fills" DROP CONSTRAINT "fills_portfolio_id_user_id_fk"',
  'ALTER TABLE "operations" DROP CONSTRAINT "operations_rolled_from_same_portfolio_fk"',
  'ALTER TABLE "operations" DROP CONSTRAINT "operations_portfolio_id_user_id_fk"',
  'DROP INDEX "operations_id_portfolio_id_user_id_idx"',
  'DROP INDEX "fills_portfolio_id_session_idx"',
  'DROP INDEX "operations_portfolio_id_status_idx"',
  'ALTER TABLE "fills" ADD CONSTRAINT "fills_operation_id_user_id_operations_id_user_id_fk" FOREIGN KEY ("operation_id","user_id") REFERENCES "public"."operations"("id","user_id")',
  'ALTER TABLE "operations" ADD CONSTRAINT "operations_rolled_from_operation_id_user_id_operations_id_user_id_fk" FOREIGN KEY ("rolled_from_operation_id","user_id") REFERENCES "public"."operations"("id","user_id")',
  'ALTER TABLE "fills" ALTER COLUMN "portfolio_id" DROP NOT NULL',
  'ALTER TABLE "operations" ALTER COLUMN "portfolio_id" DROP NOT NULL',
];

describe("migration 0062_paper_portfolios", () => {
  it("backfills a user's ledger into one real portfolio with identical dashboard figures", async () => {
    const db = getDb();
    const underlying = randomUnderlying("U");
    const call = `${underlying.slice(0, 4)}C320`;
    const market = await seedPaperMarket(db, underlying, () => [
      { ticker: call, strike: "32.00000000", close: "1.500000" },
    ]);
    seededMarkets.push(market);
    const owner = await insertUser();
    await new RiskProfileRepository(db, owner).declare({
      declaredCapital: centavosSchema.parse(10_000_000),
      limits: {
        maxLossPerOperation: decimalStringSchema.parse("0.05"),
        maxExposurePerOperation: decimalStringSchema.parse("0.2"),
        maxOpenOperations: 3,
        maxPremiumBought: decimalStringSchema.parse("0.05"),
      },
    });
    await seedOperation(db, owner, [
      { ticker: underlying, side: "buy", quantity: 200, price: "29.80", session: market.tradeDay },
      {
        ticker: tickerSchema.parse(call),
        side: "sell",
        quantity: 200,
        price: "1.45",
        session: market.tradeDay,
        expiry: market.expiry,
        costsCentavos: 230,
      },
    ]);
    await (
      await realLedger(db, owner)
    ).insertFills([
      {
        ticker: underlying,
        assetClass: "stock",
        side: "buy",
        quantity: 100,
        price: decimalStringSchema.parse("30.10"),
        session: sessionDateSchema.parse(market.sessions[3] ?? ""),
        costsCentavos: 45,
        expiry: null,
        source: "manual",
        importKey: null,
      },
    ]);
    const at = instantSchema.parse(`${market.sessions[4] ?? ""}T20:00:00.000Z`);
    const before = await loadPortfolio(db, owner, await realPortfolio(db, owner), at);
    expect(before.positions.length).toBeGreaterThan(0);
    expect(before.greeks).not.toBeNull();
    expect(before.operations).toHaveLength(1);

    await db.transaction(async (tx) => {
      for (const statement of BACK_TO_0053) {
        await tx.execute(sql.raw(statement));
      }
      await tx
        .update(fills)
        .set({ portfolioId: sql`null` })
        .where(eq(fills.userId, owner.id));
      await tx
        .update(operations)
        .set({ portfolioId: sql`null` })
        .where(eq(operations.userId, owner.id));
      await tx.delete(portfolios).where(eq(portfolios.userId, owner.id));
      for (const statement of [...BACKFILL_AND_CONSTRAINTS, ...LATER_SOURCE_CHECK]) {
        await tx.execute(sql.raw(statement));
      }
    });

    const backfilled = await db.select().from(portfolios).where(eq(portfolios.userId, owner.id));
    expect(backfilled).toEqual([
      expect.objectContaining({ kind: "real", name: "Real", startingCashCentavos: null }),
    ]);
    const after = await loadPortfolio(db, owner, await realPortfolio(db, owner), at);
    expect(after.portfolio.id).toBe(backfilled[0]?.id);
    expect(dashboard(after)).toEqual(dashboard(before));
  });
});
