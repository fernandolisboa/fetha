import { afterEach, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import {
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";
import { cashDistributions } from "@/modules/market-data/schema";

import { CashEntriesRepository } from "./cash-entries-repository";
import { PortfolioRepository } from "./portfolio-repository";
import { loadPortfolio } from "./portfolio-service";

const createdEmails: string[] = [];
const createdIsins: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
  const isins = createdIsins.splice(0);
  if (isins.length > 0) {
    await getDb().delete(cashDistributions).where(inArray(cashDistributions.isin, isins));
  }
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-portfolio-service-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Portfolio Service Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

describe("loadPortfolio cash wiring (docs/adr/0091)", () => {
  it("the real portfolio's cash is start + fills + imported cash entries, which are also listed as distributions", async () => {
    const db = getDb();
    const owner = await newUser("real");
    const real = await realPortfolio(db, owner);

    await new PortfolioRepository(db, owner, real).insertFills([
      {
        ticker: tickerSchema.parse("PETR4"),
        assetClass: "stock",
        side: "buy",
        quantity: 100,
        price: decimalStringSchema.parse("10.00"),
        session: sessionDateSchema.parse("2026-01-05"),
        costsCentavos: 0,
        expiry: null,
        source: "manual",
        importKey: null,
      },
      {
        ticker: tickerSchema.parse("PETR4"),
        assetClass: "stock",
        side: "sell",
        quantity: 100,
        price: decimalStringSchema.parse("12.00"),
        session: sessionDateSchema.parse("2026-01-10"),
        costsCentavos: 0,
        expiry: null,
        source: "manual",
        importKey: null,
      },
    ]);

    await new CashEntriesRepository(db, owner, real).insertMany([
      {
        ticker: tickerSchema.parse("PETR4"),
        kind: "dividend",
        creditedOn: "2026-01-08",
        quantity: 100,
        amountPerShare: decimalStringSchema.parse("0.47"),
        amountCentavos: 4700,
        institution: "XP",
        importKey: crypto.randomUUID(),
      },
    ]);

    const at = instantSchema.parse("2026-01-20T12:00:00.000Z");
    const model = await loadPortfolio(db, owner, real, at);

    // start (0, no declared risk profile) + fills (-100000 buy, +120000 sell) + cash entry (4700).
    expect(model.cash).toBe(0 - 100_000 + 120_000 + 4700);
    expect(model.distributions).toEqual([
      { ticker: "PETR4", kind: "dividend", creditedOn: "2026-01-08", amountCentavos: 4700 },
    ]);
  });

  it("a paper portfolio's cash is start + fills + derived credits, dated and paid on or before today only", async () => {
    const db = getDb();
    const owner = await newUser("paper");
    const paper = await paperPortfolio(db, owner, "Simulada", 10_000_000);
    // Synthetic, never reused elsewhere: distributionsForTickers reads every distribution for a
    // ticker regardless of isin, so a real B3 ticker here could pick up rows another, concurrent
    // test file inserted for it.
    const ticker = tickerSchema.parse(
      `T${crypto.randomUUID().replaceAll("-", "").slice(0, 7).toUpperCase()}`,
    );

    await new PortfolioRepository(db, owner, paper).insertFills([
      {
        ticker,
        assetClass: "stock",
        side: "buy",
        quantity: 100,
        price: decimalStringSchema.parse("10.00"),
        session: sessionDateSchema.parse("2026-01-05"),
        costsCentavos: 0,
        expiry: null,
        source: "paper",
        importKey: null,
      },
      {
        ticker,
        assetClass: "stock",
        side: "sell",
        quantity: 100,
        price: decimalStringSchema.parse("12.00"),
        session: sessionDateSchema.parse("2026-01-17"),
        costsCentavos: 0,
        expiry: null,
        source: "paper",
        importKey: null,
      },
    ]);

    const isin = (suffix: string) =>
      `TEST${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}${suffix}`;
    const isins = [isin("1"), isin("2"), isin("3")];
    createdIsins.push(...isins);
    await db.insert(cashDistributions).values([
      {
        ticker,
        isin: isins[0] as string,
        kind: "dividend",
        amountPerShare: "0.47",
        lastComSession: "2026-01-10",
        paymentDate: "2026-01-15",
        approvedOn: "2026-01-01",
      },
      {
        ticker,
        isin: isins[1] as string,
        kind: "jcp",
        amountPerShare: "9.00",
        lastComSession: "2026-01-10",
        paymentDate: "2026-02-25",
        approvedOn: "2026-01-01",
      },
      {
        ticker,
        isin: isins[2] as string,
        kind: "income",
        amountPerShare: "99.00",
        lastComSession: "2026-01-10",
        paymentDate: null,
        approvedOn: "2026-01-01",
      },
    ]);

    const at = instantSchema.parse("2026-01-20T12:00:00.000Z");
    const model = await loadPortfolio(db, owner, paper, at);

    // start (10,000,000) + fills (-100000 buy, +120000 sell) + the one dated, already-paid credit
    // (100 shares held through the com session x 0.47 = 4700); the undated row and the one whose
    // payment date is still in the future never contribute.
    expect(model.cash).toBe(10_000_000 - 100_000 + 120_000 + 4700);
    expect(model.distributions).toEqual([
      { ticker, kind: "dividend", creditedOn: "2026-01-15", amountCentavos: 4700 },
    ]);
  });
});
