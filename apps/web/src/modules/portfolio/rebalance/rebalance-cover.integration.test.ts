import { afterEach, describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  sessionDateSchema,
  tickerSchema,
  type SessionDate,
} from "@fetha/contracts";

import { getDb } from "@/db/client";
import {
  closeOf,
  openOf,
  seedBackdatedMarket,
  type BackdatedMarket,
} from "@/db/test/backdated-market";
import { deleteTestUser } from "@/db/test/cleanup";
import { randomUnderlying } from "@/db/test/paper-market";
import { realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";
import { corporateActionFactors } from "@/modules/market-data/schema";

import { planOperation } from "../operation-plan";
import { PortfolioRepository, type NewFill } from "../portfolio-repository";
import { corporateActionsByUnderlying, loadPortfolio, seriesByHolding } from "../portfolio-service";
import { ledgerBalances } from "./propose";

const createdEmails: string[] = [];
const seededMarkets: BackdatedMarket[] = [];

afterEach(async () => {
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  for (const market of seededMarkets.splice(0)) {
    await market.cleanup();
  }
});

async function signUp() {
  const email = `fetha-rebalance-cover-${crypto.randomUUID()}@example.com`;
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

interface Trade {
  instrument: "stock" | "call";
  side: "buy" | "sell";
  session: number;
}

// Five sessions with a call expiring on the last, and no factor yet unless given.
async function setUp(start: string, factors: { exIndex: number; factor: string }[] = []) {
  const db = getDb();
  const underlying = randomUnderlying("K");
  const call = tickerSchema.parse(`${underlying.slice(0, 4)}J320`);
  const market = await seedBackdatedMarket(db, {
    underlying,
    start,
    closes: ["30", "30", "15", "15", "15"],
    options: [
      { ticker: call, right: "call", strike: "32", expiryIndex: 4, closes: new Map([[0, "1"]]) },
    ],
    factors,
  });
  seededMarkets.push(market);
  const sessions = market.sessions.map((date) => sessionDateSchema.parse(date));
  const sessionAt = (index: number): SessionDate => sessionDateSchema.parse(sessions[index]);

  const owner = await signUp();
  const portfolio = await realPortfolio(db, owner);
  const repository = new PortfolioRepository(db, owner, portfolio);
  const fill = ({ instrument, side, session }: Trade): NewFill => ({
    ticker: instrument === "call" ? call : underlying,
    assetClass: instrument === "call" ? "option" : "stock",
    side,
    quantity: 100,
    price: decimalStringSchema.parse(instrument === "call" ? "1" : "30"),
    session: sessionAt(session),
    costsCentavos: 0,
    expiry: instrument === "call" ? sessionAt(4) : null,
    source: "manual",
    importKey: null,
  });

  const group = async (trades: Trade[]) => {
    const fills = trades.map(fill);
    const series = await seriesByHolding(db, fills);
    const factorsOfUnderlying = await corporateActionsByUnderlying(db, [underlying]);
    const { ids } = await repository.insertFills(fills);
    const grouped = await repository.group(null, ids, (rows) => {
      const plan = planOperation(rows, series, factorsOfUnderlying);
      if (!plan.ok) return plan;
      const { expiry, openedAt, status, closedAt } = plan.state;
      return { ok: true, state: { underlying, expiry, openedAt, status, closedAt } };
    });
    expect(grouped.ok).toBe(true);
  };
  const addUnassigned = (trade: Trade) => repository.insertFills([fill(trade)]);
  const at = closeOf(sessionAt(3)).toISOString();
  const recordFactor = async (factor: string) => {
    const exDate = sessionAt(2);
    await db
      .insert(corporateActionFactors)
      .values({ ticker: underlying, exDate, asOf: openOf(exDate), factor });
  };
  return { db, owner, portfolio, underlying, at, group, addUnassigned, recordFactor };
}

const buyStock: Trade = { instrument: "stock", side: "buy", session: 0 };
const sellCall: Trade = { instrument: "call", side: "sell", session: 0 };

describe("ledgerBalances across a split (#529)", () => {
  it("locks a covered call's shares on today's basis", async () => {
    const test = await setUp("1973-05-07", [{ exIndex: 2, factor: "0.5" }]);
    await test.group([buyStock, sellCall]);
    await test.addUnassigned({ instrument: "stock", side: "buy", session: 3 });

    const { free } = await ledgerBalances(test.db, test.owner, test.portfolio, test.at);

    // 100 covered shares are 200 after the split, plus 100 bought since: 300 held, 100 free.
    expect([...free]).toEqual([[test.underlying, 100]]);
  });

  it("frees nothing of a covered call closed before its split was recorded", async () => {
    const test = await setUp("1973-06-04");
    await test.group([
      buyStock,
      sellCall,
      { instrument: "stock", side: "sell", session: 3 },
      { instrument: "call", side: "buy", session: 3 },
    ]);
    await test.recordFactor("0.5");

    const { free } = await ledgerBalances(test.db, test.owner, test.portfolio, test.at);
    const model = await loadPortfolio(test.db, test.owner, test.portfolio, test.at);

    expect([...free]).toEqual([]);
    expect(model.operations[0]).toMatchObject({
      operation: { status: "closed" },
      state: null,
      realized: { kind: "still_open" },
      coveringShares: 100,
    });
  });

  it("keeps what a bonus added to an options-only operation open after the nominal sale", async () => {
    const test = await setUp("1973-08-06", [{ exIndex: 2, factor: "0.90909091" }]);
    await test.group([
      { instrument: "call", side: "buy", session: 0 },
      { instrument: "call", side: "sell", session: 3 },
    ]);

    const model = await loadPortfolio(test.db, test.owner, test.portfolio, test.at);

    expect(model.operations[0]).toMatchObject({
      state: {
        status: "open",
        legs: [expect.objectContaining({ quantity: 10 })],
        corporateActionNormalizationSkipped: false,
      },
      entryPayoff: { kind: "adjusted" },
      pendingSettlement: false,
    });
  });

  it("keeps an options-only operation open with no legs to settle when its event is refused", async () => {
    const test = await setUp("1973-07-02", [{ exIndex: 2, factor: "0" }]);
    await test.group([
      { instrument: "call", side: "buy", session: 0 },
      { instrument: "call", side: "sell", session: 3 },
    ]);

    const model = await loadPortfolio(test.db, test.owner, test.portfolio, test.at);

    expect(model.operations[0]).toMatchObject({
      state: { status: "open", legs: [], corporateActionNormalizationSkipped: true },
      entryPayoff: { kind: "adjusted" },
      pendingSettlement: false,
    });
    expect(model.pendingSettlements).toEqual([]);
  });
});
