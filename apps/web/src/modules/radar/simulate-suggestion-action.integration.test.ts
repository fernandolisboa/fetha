import { afterEach, describe, expect, it, vi } from "vitest";
import { B3_DEFAULT_COST_MODEL, decimalStringSchema, quantitySchema } from "@fetha/contracts";
import { engine } from "@fetha/engine";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import {
  afterCloseOf,
  randomUnderlying,
  seedPaperMarket,
  type PaperMarket,
} from "@/db/test/paper-market";
import { paperPortfolio, realPortfolio } from "@/db/test/portfolio";
import { seedSuggestion, type SeededSuggestion } from "@/db/test/suggestion";
import { user } from "@/modules/auth/schema";
import { PortfolioRepository } from "@/modules/portfolio/portfolio-repository";
import { PortfoliosRepository } from "@/modules/portfolio/portfolios-repository";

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

const { simulateSuggestionAction } = await import("./simulate-suggestion-action");

const createdEmails: string[] = [];
const seededMarkets: PaperMarket[] = [];
const seededSuggestions: SeededSuggestion[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  for (const suggestion of seededSuggestions.splice(0)) {
    await suggestion.cleanup();
  }
  for (const market of seededMarkets.splice(0)) {
    await market.cleanup();
  }
});

async function signUp(label: string): Promise<CurrentUser> {
  const email = `fetha-simulate-suggestion-${label}-${crypto.randomUUID()}@example.com`;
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

// The seeded suggestion is one lot of a bull call spread: the 31 call bought, the 33 call sold.
async function seedSuggestedSpread() {
  const db = getDb();
  const underlying = randomUnderlying("V");
  const bought = `${underlying.slice(0, 4)}G310`;
  const sold = `${underlying.slice(0, 4)}G330`;
  const market = await seedPaperMarket(db, underlying, () => [
    { ticker: bought, strike: "31.00000000", close: "1.900000" },
    { ticker: sold, strike: "33.00000000", close: "0.950000" },
  ]);
  seededMarkets.push(market);
  const suggestion = await seedSuggestion(db, underlying, market.tradeDay, market.expiry);
  seededSuggestions.push(suggestion);
  return { market, suggestionId: suggestion.id, bought, sold };
}

function optionCosts(price: string): number {
  return engine.fillCosts({
    costModel: B3_DEFAULT_COST_MODEL,
    assetClass: "option",
    price: decimalStringSchema.parse(price),
    quantity: quantitySchema.parse(100),
  });
}

describe("simulateSuggestionAction (docs/adr/0083 item 9)", () => {
  it("writes the suggestion's lot as paper fills of one operation at the reference close", async () => {
    const { market, suggestionId, bought, sold } = await seedSuggestedSpread();
    afterCloseOf(market.tradeDay);
    const owner = await signUp("spread");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner, "Travas");

    const result = await simulateSuggestionAction(suggestionId, {
      kind: "existing",
      portfolioId: paper.id,
    });
    expect(result).toMatchObject({ status: "ok", portfolioId: paper.id });
    if (result.status !== "ok") throw new Error("unreachable");

    const ledger = new PortfolioRepository(getDb(), owner, paper);
    const fills = await ledger.listFills();
    expect(
      fills.map(
        ({ ticker, side, quantity, price, costsCentavos, source, session, operationId }) => ({
          ticker,
          side,
          quantity,
          price,
          costsCentavos,
          source,
          session,
          operationId,
        }),
      ),
    ).toEqual([
      {
        ticker: bought,
        side: "buy",
        quantity: 100,
        price: "1.900000",
        costsCentavos: optionCosts("1.900000"),
        source: "paper",
        session: market.tradeDay,
        operationId: result.operationId,
      },
      {
        ticker: sold,
        side: "sell",
        quantity: 100,
        price: "0.950000",
        costsCentavos: optionCosts("0.950000"),
        source: "paper",
        session: market.tradeDay,
        operationId: result.operationId,
      },
    ]);
    expect(await ledger.listOperations()).toEqual([
      expect.objectContaining({
        id: result.operationId,
        underlying: market.underlying,
        status: "open",
        expiry: market.expiry,
      }),
    ]);
    expect(
      await new PortfolioRepository(
        getDb(),
        owner,
        await realPortfolio(getDb(), owner),
      ).listFills(),
    ).toEqual([]);
  });

  it("creates the paper portfolio in the same step, and creates nothing when the legs cannot be priced", async () => {
    const { market, suggestionId } = await seedSuggestedSpread();
    const owner = await signUp("new");
    currentUser = owner;

    afterCloseOf(market.sessions[1] ?? "");
    expect(
      await simulateSuggestionAction(suggestionId, {
        kind: "new",
        name: "Cedo demais",
        startingCash: "20.000",
      }),
    ).toEqual({ status: "error", error: "unpriced" });

    afterCloseOf(market.tradeDay);
    const created = await simulateSuggestionAction(suggestionId, {
      kind: "new",
      name: "Outra",
      startingCash: "20.000",
    });
    expect(created).toMatchObject({ status: "ok" });
    expect(
      (await new PortfoliosRepository(getDb(), owner).list())
        .filter((ref) => ref.kind === "paper")
        .map((ref) => [ref.name, ref.startingCashCentavos]),
    ).toEqual([["Outra", 2_000_000]]);
  });

  it("refuses an unknown suggestion and user B's simulation into user A's paper portfolio", async () => {
    const { market, suggestionId } = await seedSuggestedSpread();
    afterCloseOf(market.tradeDay);
    const a = await signUp("iso-a");
    const b = await signUp("iso-b");
    const aPaper = await paperPortfolio(getDb(), a, "Do A");

    currentUser = b;
    expect(
      await simulateSuggestionAction(suggestionId, { kind: "existing", portfolioId: aPaper.id }),
    ).toEqual({ status: "error", error: "not_found" });
    expect(
      await simulateSuggestionAction(crypto.randomUUID(), {
        kind: "new",
        name: "Nada",
        startingCash: "1000",
      }),
    ).toEqual({ status: "error", error: "not_found" });
    expect(
      (await new PortfoliosRepository(getDb(), b).list()).filter((ref) => ref.kind === "paper"),
    ).toEqual([]);
    expect(await new PortfolioRepository(getDb(), a, aPaper).listFills()).toEqual([]);
  });
});
