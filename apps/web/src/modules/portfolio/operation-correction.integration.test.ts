import { readFileSync } from "node:fs";
import path from "node:path";

import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  confidenceSchema,
  decimalStringSchema,
  quantitySchema,
  tickerSchema,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import { engine as realEngine } from "@fetha/engine";

import type { Database } from "@/db/client";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { addStockFill, seedOperation, type FillSeed } from "@/db/test/held-operation";
import { paperPortfolio, realPortfolio, settlementBasisOf } from "@/db/test/portfolio";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { user } from "@/modules/auth/schema";
import { DEFAULT_COST_MODEL } from "@/modules/backtests";
import { DecisionScoresRepository } from "@/modules/decisions/decision-scores-repository";
import { DecisionsRepository } from "@/modules/decisions/decisions-repository";
import { dueDecisionUserIds } from "@/modules/decisions/due-decision-users";
import { scoreDueDecisions } from "@/modules/decisions/scoring-service";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertCorporateActionFactor } from "@/modules/market-data/repositories/corporate-action-repository";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { upsertCashDistributions } from "@/modules/market-data/repositories/cash-distribution-repository";
import {
  candles,
  cashDistributions,
  optionSeries,
  tradingSessions,
  corporateActionFactors,
} from "@/modules/market-data/schema";

import { heldOperationForScoring } from "./held-operations";
import { ledgerBasis } from "./operation-correction";
import { planOperation } from "./operation-plan";
import { PortfolioRepository, type PlanFromFills } from "./portfolio-repository";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";
import { seriesByHolding } from "./portfolio-service";

let currentUser: CurrentUser | null = null;

vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  return {
    ...actual,
    requireUser: (): Promise<CurrentUser> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(currentUser);
    },
    forCurrentUser: <T extends UserScopedRepository>(
      db: Database,
      Repository: new (db: Database, user: CurrentUser) => T,
    ): Promise<T> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(new Repository(db, currentUser));
    },
  };
});

const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath }));

const { recordAccess } = vi.hoisted(() => ({ recordAccess: vi.fn(() => Promise.resolve()) }));

vi.mock("@/modules/audit", async () => {
  const actual = await vi.importActual<typeof import("@/modules/audit")>("@/modules/audit");
  return { ...actual, recordAccess };
});

const { correctOperationAction, previewCorrectionAction } = await import("./correction-actions");
const { confirmSettlementAction, groupFillsAction, importFillsAction, recordFillAction } =
  await import("./portfolio-actions");
const { loadPortfolio } = await import("./portfolio-service");
const { nowInstant } = await import("@/lib/instant");

// Sessions of 1998, apart from the dates other suites seed: every expiry is long past.
const SESSIONS = [
  "1998-03-02",
  "1998-03-03",
  "1998-03-04",
  "1998-03-05",
  "1998-03-06",
  "1998-03-09",
  "1998-03-10",
  "1998-03-11",
  "1998-03-12",
  "1998-03-13",
] as SessionDate[];
const [S0, S1, S2, S3, , , , EXPIRY, , LAST] = SESSIONS as [
  SessionDate,
  SessionDate,
  SessionDate,
  SessionDate,
  SessionDate,
  SessionDate,
  SessionDate,
  SessionDate,
  SessionDate,
  SessionDate,
];

const createdEmails: string[] = [];
const underlyings: string[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  for (const underlying of underlyings.splice(0)) {
    await db.delete(candles).where(eq(candles.ticker, underlying));
    await db.delete(optionSeries).where(eq(optionSeries.underlying, underlying));
    await db.delete(corporateActionFactors).where(eq(corporateActionFactors.ticker, underlying));
    await db.delete(cashDistributions).where(eq(cashDistributions.ticker, underlying));
  }
  await db.delete(tradingSessions).where(inArray(tradingSessions.date, SESSIONS));
});

async function signIn(label: string): Promise<CurrentUser> {
  const email = `fetha-correction-${label}-${crypto.randomUUID()}@example.com`;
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

interface Market {
  underlying: Ticker;
  call: Ticker;
  otherCall: Ticker;
}

// The underlying closes at 30 until the expiry and at 35 from it: the 32 call ends in the money.
async function seedMarket(): Promise<Market> {
  const db = getDb();
  const underlying = tickerSchema.parse(
    `Y${crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}3`,
  );
  underlyings.push(underlying);
  await db
    .insert(tradingSessions)
    .values(
      SESSIONS.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    )
    .onConflictDoNothing();
  for (const session of SESSIONS) {
    const close = session >= EXPIRY ? "35.000000" : "30.000000";
    await upsertDailyCandles(db, session, new Date(`${session}T20:00:00.000Z`), [
      cotahistStockRowSchema.parse({
        kind: "stock",
        session,
        ticker: underlying,
        open: close,
        high: close,
        low: close,
        average: close,
        close,
        trades: 100,
        tradedQuantity: 10000,
      }),
    ]);
  }
  const call = tickerSchema.parse(`${underlying.slice(0, 7)}C32`);
  const otherCall = tickerSchema.parse(`${underlying.slice(0, 7)}C40`);
  await db.insert(optionSeries).values(
    [
      { ticker: call, strike: "32.00000000" },
      { ticker: otherCall, strike: "40.00000000" },
    ].map(({ ticker, strike }) => ({
      isin: `ISIN-${ticker}`,
      ticker,
      underlying,
      right: "call",
      strike,
      expiry: EXPIRY,
      style: "european",
      asOf: new Date(`${S0}T13:00:00.000Z`),
    })),
  );
  return { underlying, call, otherCall };
}

const stock = (
  market: Market,
  side: "buy" | "sell",
  price: string,
  session: SessionDate,
  quantity = 100,
): FillSeed => ({ ticker: market.underlying, side, quantity, price, session });

async function ledger(owner: CurrentUser, portfolio?: PortfolioRef) {
  const db = getDb();
  return new PortfolioRepository(db, owner, portfolio ?? (await realPortfolio(db, owner)));
}

async function snapshot(owner: CurrentUser, operationId: string, portfolio?: PortfolioRef) {
  const db = getDb();
  const target = portfolio ?? (await realPortfolio(db, owner));
  const model = await loadPortfolio(db, owner, target, nowInstant());
  const row = model.operations.find((entry) => entry.operation.id === operationId);
  if (!row) throw new Error("test setup: operation not listed");
  return {
    cash: model.cash,
    operation: row.operation,
    realized: row.realized,
    pending: row.pendingSettlement,
    fills: model.fills
      .filter((fill) => fill.operationId === operationId)
      .map(({ ticker, side, quantity, price, costsCentavos, session, source }) => ({
        ticker,
        side,
        quantity,
        price,
        costsCentavos,
        session,
        source,
      })),
  };
}

async function fillIdOf(
  owner: CurrentUser,
  operationId: string,
  match: { side: "buy" | "sell"; ticker: Ticker },
): Promise<string> {
  const fill = (await (await ledger(owner)).listFills()).find(
    (candidate) =>
      candidate.operationId === operationId &&
      candidate.side === match.side &&
      candidate.ticker === match.ticker,
  );
  if (!fill) throw new Error("test setup: no such fill");
  return fill.id;
}

async function preview(operationId: string, edits: unknown[], portfolioId?: string) {
  if (!currentUser) throw new Error("test setup: no session");
  return previewCorrectionAction({
    portfolioId: portfolioId ?? (await realPortfolio(getDb(), currentUser)).id,
    operationId,
    edits,
  });
}

async function correct(operationId: string, edits: unknown[], portfolioId?: string) {
  if (!currentUser) throw new Error("test setup: no session");
  const id = portfolioId ?? (await realPortfolio(getDb(), currentUser)).id;
  const seen = await preview(operationId, edits, id);
  if (seen.status !== "ok") return seen;
  return correctOperationAction({
    portfolioId: id,
    operationId,
    edits,
    basis: seen.preview.basis,
  });
}

const planFor =
  (series: Awaited<ReturnType<typeof seriesByHolding>>): PlanFromFills =>
  (fills) => {
    const planned = planOperation(fills, series);
    if (!planned.ok) return planned;
    const { underlying, expiry, openedAt, status, closedAt } = planned.state;
    return { ok: true, state: { underlying, expiry, openedAt, status, closedAt } };
  };

// A covered call rolled from the 32 strike into the 40 one.
async function seedRoll(owner: CurrentUser, market: Market) {
  const db = getDb();
  const { operationId, fillIds } = await seedOperation(db, owner, [
    stock(market, "buy", "30", S0),
    { ticker: market.call, side: "sell", quantity: 100, price: "1.5", session: S1, expiry: EXPIRY },
  ]);
  const repository = await ledger(owner);
  const leg = (ticker: Ticker, side: "buy" | "sell", price: string) => ({
    ticker,
    assetClass: "option" as const,
    side,
    quantity: 100,
    price: decimalStringSchema.parse(price),
    session: S2,
    costsCentavos: 0,
    expiry: EXPIRY,
    source: "manual" as const,
    importKey: null,
  });
  const series = await seriesByHolding(db, [
    leg(market.call, "buy", "0.5"),
    leg(market.otherCall, "sell", "1"),
  ]);
  const decide = (horizon?: SessionDate) =>
    recordHeldDecision(owner, market, operationId, fillIds, horizon);
  return {
    sourceId: operationId,
    decide,
    roll: async () => {
      const rolled = await repository.roll(
        operationId,
        fillIds,
        [leg(market.call, "buy", "0.5")],
        [leg(market.otherCall, "sell", "1")],
        S2,
        planFor(series),
      );
      if (!rolled.ok) throw new Error(`test setup: roll refused (${rolled.reason})`);
      return rolled.newOperationId;
    },
  };
}

async function recordHeldDecision(
  owner: CurrentUser,
  market: Market,
  operationId: string,
  fillIds: string[],
  horizon: SessionDate = LAST,
) {
  return new DecisionsRepository(getDb(), owner).record({
    kind: "hold",
    originKind: "held_operation",
    signalId: null,
    contemplatedOperationId: null,
    operationId,
    strategyVersionId: null,
    inputs: {
      originKind: "held_operation",
      underlying: market.underlying,
      expiry: null,
      openedAt: S0,
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: market.underlying,
          quantity: quantitySchema.parse(100),
          entryPrice: "30.000000" as DecimalString,
        },
      ],
      fillIds,
    },
    rationale: "Correction integration test",
    claim: { kind: "operation_pnl_positive" },
    confidence: confidenceSchema.parse("0.6"),
    horizon,
    costModel: DEFAULT_COST_MODEL,
    decidedAt: new Date(`${S1}T15:00:00.000Z`),
  });
}

async function scoreOf(owner: CurrentUser, decisionId: string) {
  return (await new DecisionScoresRepository(getDb(), owner).findForDecisions([decisionId])).get(
    decisionId,
  );
}

const score = (session: SessionDate = LAST) =>
  scoreDueDecisions(getDb(), { okSessions: [session] });

describe("correcting a closed operation", () => {
  async function closedOperation() {
    const owner = await signIn("closed");
    const market = await seedMarket();
    const { operationId } = await seedOperation(getDb(), owner, [
      stock(market, "buy", "30", S0),
      stock(market, "sell", "35", S2),
    ]);
    const buy = await fillIdOf(owner, operationId, { side: "buy", ticker: market.underlying });
    const sell = await fillIdOf(owner, operationId, { side: "sell", ticker: market.underlying });
    return { owner, market, operationId, buy, sell };
  }

  it("previews and then applies a corrected price to result, cash and status", async () => {
    const { owner, operationId, buy } = await closedOperation();
    const before = await snapshot(owner, operationId);

    const seen = await preview(operationId, [{ fillId: buy, price: "31,00" }]);
    expect(seen).toMatchObject({
      status: "ok",
      preview: {
        before: { status: "closed", result: { kind: "realized", value: 50_000 } },
        after: { status: "closed", result: { kind: "realized", value: 40_000 } },
        cashChangeCentavos: -10_000,
        editedFills: [{ before: { price: "30.000000" }, after: { price: "31" } }],
      },
    });
    expect(await snapshot(owner, operationId)).toEqual(before);

    expect(await correct(operationId, [{ fillId: buy, price: "31,00" }])).toEqual({
      status: "ok",
    });
    const after = await snapshot(owner, operationId);
    expect(after.realized).toEqual({ kind: "realized", value: 40_000 });
    expect(after.cash).toBe(before.cash - 10_000);
    expect(after.operation).toMatchObject({ status: "closed", closedAt: S2, openedAt: S0 });
  });

  it("corrects the quantity on both sides together", async () => {
    const { owner, operationId, buy, sell } = await closedOperation();
    await correct(operationId, [
      { fillId: buy, quantity: "200" },
      { fillId: sell, quantity: "200" },
    ]);
    expect((await snapshot(owner, operationId)).realized).toEqual({
      kind: "realized",
      value: 100_000,
    });
  });

  it("previews the quantity on today's basis after a split (#505)", async () => {
    const owner = await signIn("preview-after-split");
    const market = await seedMarket();
    const { operationId } = await seedOperation(getDb(), owner, [stock(market, "buy", "30", S0)]);
    await upsertCorporateActionFactor(getDb(), {
      ticker: market.underlying,
      exDate: S2,
      asOf: new Date(`${S2}T13:00:00.000Z`),
      factor: decimalStringSchema.parse("0.33333333"),
    });
    const buy = await fillIdOf(owner, operationId, { side: "buy", ticker: market.underlying });

    expect(await preview(operationId, [{ fillId: buy, price: "31,00" }])).toMatchObject({
      status: "ok",
      preview: { after: { legs: [{ ticker: market.underlying, side: "buy", quantity: 300 }] } },
    });
  });

  it("opens the operation when a leg is left and closes it again with a second correction", async () => {
    const { owner, operationId, sell } = await closedOperation();
    const before = await snapshot(owner, operationId);

    await correct(operationId, [{ fillId: sell, quantity: "60" }]);
    expect((await snapshot(owner, operationId)).operation).toMatchObject({
      status: "open",
      closedAt: null,
    });

    await correct(operationId, [{ fillId: sell, quantity: "100" }]);
    expect(await snapshot(owner, operationId)).toEqual(before);
  });

  it("gives the same numbers and dates after an edit and the edit back", async () => {
    const { owner, operationId, buy } = await closedOperation();
    const before = await snapshot(owner, operationId);
    await correct(operationId, [{ fillId: buy, price: "31", costs: "4,90" }]);
    await correct(operationId, [{ fillId: buy, price: "30", costs: "0,00" }]);
    expect(await snapshot(owner, operationId)).toEqual(before);
  });

  it("refuses a confirmation whose preview is stale and writes nothing", async () => {
    const { owner, operationId, buy, sell } = await closedOperation();
    const edits = [{ fillId: buy, price: "31" }];
    const seen = await preview(operationId, edits);
    if (seen.status !== "ok") throw new Error("test setup: preview refused");
    await correct(operationId, [{ fillId: sell, price: "36" }]);
    const before = await snapshot(owner, operationId);

    const result = await correctOperationAction({
      portfolioId: (await realPortfolio(getDb(), owner)).id,
      operationId,
      edits,
      basis: seen.preview.basis,
    });

    expect(result).toEqual({ status: "error", error: "conflict" });
    expect(await snapshot(owner, operationId)).toEqual(before);
  });

  it("refuses blank costs and a quantity that is not a whole number", async () => {
    const { operationId, buy } = await closedOperation();
    expect(await preview(operationId, [{ fillId: buy, costs: "" }])).toEqual({
      status: "error",
      error: "invalid_input",
    });
    expect(await preview(operationId, [{ fillId: buy, quantity: "1,5" }])).toEqual({
      status: "error",
      error: "invalid_quantity",
    });
  });
});

describe("reopening an expired operation", () => {
  it("undoes the settlement, and confirming it again gives exactly the same numbers", async () => {
    const owner = await signIn("expired");
    const market = await seedMarket();
    const { operationId } = await seedOperation(getDb(), owner, [
      stock(market, "buy", "30", S0),
      {
        ticker: market.call,
        side: "sell",
        quantity: 100,
        price: "1.5",
        session: S1,
        expiry: EXPIRY,
      },
    ]);
    const portfolioId = (await realPortfolio(getDb(), owner)).id;
    const settle = async () =>
      confirmSettlementAction({
        portfolioId,
        operationId,
        basis: await settlementBasisOf(getDb(), currentUser, operationId),
        choices: [
          {
            ticker: market.call,
            outcome: "assigned",
            price: "32,00",
            costs: "1,00",
            quantity: 100,
            cashSettlementValue: null,
          },
        ],
      });
    expect(await settle()).toEqual({ status: "ok" });
    const settled = await snapshot(owner, operationId);
    expect(settled.operation.status).toBe("expired");

    const seen = await preview(operationId, []);
    expect(seen).toMatchObject({
      status: "ok",
      preview: { after: { status: "open", pendingSettlement: true, result: null } },
    });
    expect(await correct(operationId, [])).toEqual({ status: "ok" });

    const reopened = await snapshot(owner, operationId);
    expect(reopened.operation).toMatchObject({ status: "open", closedAt: null });
    expect(reopened.pending).toBe(true);
    expect(reopened.fills.map((fill) => fill.source)).toEqual(["manual", "manual"]);

    expect(await settle()).toEqual({ status: "ok" });
    expect(await snapshot(owner, operationId)).toEqual(settled);
  });
});

describe("correcting around a roll", () => {
  it("keeps the rolled operation closed, its opening session and the link, and the next one untouched", async () => {
    const owner = await signIn("roll");
    const market = await seedMarket();
    const { sourceId, roll } = await seedRoll(owner, market);
    const childId = await roll();
    const sourceBefore = await snapshot(owner, sourceId);
    const childBefore = await snapshot(owner, childId);
    const sold = await fillIdOf(owner, sourceId, { side: "sell", ticker: market.call });

    expect(await correct(sourceId, [{ fillId: sold, price: "2,00" }])).toEqual({ status: "ok" });

    const source = await snapshot(owner, sourceId);
    expect(source.operation).toEqual(sourceBefore.operation);
    expect(source.operation.openedAt).toBe(S0);
    expect(source.realized).toEqual({ kind: "realized", value: 15_000 });
    const child = await snapshot(owner, childId);
    expect(child.operation).toEqual(childBefore.operation);
    expect(child.operation.rolledFromOperationId).toBe(sourceId);
    expect(child.fills).toEqual(childBefore.fills);
  });

  it("refuses a quantity that would give the rolled operation a position, writing nothing", async () => {
    const owner = await signIn("roll-open");
    const market = await seedMarket();
    const { sourceId, roll } = await seedRoll(owner, market);
    await roll();
    const before = await snapshot(owner, sourceId);
    const sold = await fillIdOf(owner, sourceId, { side: "sell", ticker: market.call });

    expect(await correct(sourceId, [{ fillId: sold, quantity: "60" }])).toEqual({
      status: "error",
      error: "roll_source_open",
    });
    expect(await snapshot(owner, sourceId)).toEqual(before);
  });
});

describe("correcting an imported fill", () => {
  it("keeps the correction when the same file is imported again", async () => {
    const owner = await signIn("import");
    const bytes = readFileSync(
      path.join(import.meta.dirname, "b3-import", "fixtures", "negociacao.xlsx"),
    );
    const importFile = () => {
      const form = new FormData();
      form.set("file", new File([bytes], "negociacao.xlsx"));
      return importFillsAction(form);
    };
    expect(await importFile()).toMatchObject({ status: "ok" });
    const repository = await ledger(owner);
    const imported = (await repository.listFills()).find((fill) => fill.assetClass === "stock");
    if (!imported) throw new Error("test setup: no stock fill in the fixture");
    const grouped = await repository.group(null, [imported.id], planFor(new Map()));
    if (!grouped.ok) throw new Error("test setup: grouping failed");

    expect(
      await preview(grouped.operationId, [{ fillId: imported.id, price: "99" }]),
    ).toMatchObject({ status: "ok", preview: { importedFillEdited: true } });
    await correct(grouped.operationId, [{ fillId: imported.id, price: "99" }]);

    expect(await importFile()).toMatchObject({ status: "ok", inserted: 0 });
    const after = (await repository.listFills()).find((fill) => fill.id === imported.id);
    expect(after).toMatchObject({ price: "99.000000", source: "b3_import" });
  });
});

describe("correcting a paper operation with a dividend", () => {
  it("counts the change in the credited distribution in the cash change", async () => {
    const owner = await signIn("paper");
    const market = await seedMarket();
    const paper = await paperPortfolio(getDb(), owner);
    await upsertCashDistributions(getDb(), [
      {
        ticker: market.underlying,
        isin: `ISIN-${market.underlying}`,
        kind: "dividend",
        amountPerShare: "1.00000000000",
        lastComSession: S1,
        paymentDate: S2,
        approvedOn: S0,
      },
    ]);
    const { operationId } = await seedOperation(
      getDb(),
      owner,
      [stock(market, "buy", "30", S0), stock(market, "sell", "35", S3)],
      paper,
    );
    const fills = await (await ledger(owner, paper)).listFills();
    const edits = fills.map((fill) => ({ fillId: fill.id, quantity: "200" }));
    const before = await snapshot(owner, operationId, paper);

    const seen = await preview(operationId, edits, paper.id);
    expect(seen).toMatchObject({ status: "ok", preview: { cashChangeCentavos: 60_000 } });
    await correct(operationId, edits, paper.id);
    expect((await snapshot(owner, operationId, paper)).cash).toBe(before.cash + 60_000);
  });
});

describe("correcting a paper operation with a fraction (#567)", () => {
  it("counts the fraction credit that goes away in the cash change", async () => {
    const owner = await signIn("paper-fraction");
    const market = await seedMarket();
    const paper = await paperPortfolio(getDb(), owner);
    const { operationId, fillIds } = await seedOperation(
      getDb(),
      owner,
      [{ ...stock(market, "buy", "30", S0), quantity: 50 }],
      paper,
    );
    await upsertCorporateActionFactor(getDb(), {
      ticker: market.underlying,
      exDate: S2,
      asOf: new Date(`${S2}T13:00:00.000Z`),
      factor: decimalStringSchema.parse("0.97087379"),
    });

    // 100 / 0.97087379 is a whole 103: the half share's 15,00 goes away with 50 x 30,00 more paid.
    const seen = await preview(operationId, [{ fillId: fillIds[0], quantity: "100" }], paper.id);
    expect(seen).toMatchObject({ status: "ok", preview: { cashChangeCentavos: -151_500 } });
  });
});

describe("scores of a corrected operation", () => {
  async function scoredDecision(label: string) {
    const owner = await signIn(label);
    const market = await seedMarket();
    const { operationId, fillIds } = await seedOperation(getDb(), owner, [
      stock(market, "buy", "30", S0),
    ]);
    const decision = await recordHeldDecision(owner, market, operationId, fillIds);
    await score();
    const buy = fillIds[0] ?? "";
    return { owner, market, operationId, decision, buy };
  }

  it("marks the score outdated, out of the statistics, due again and rescored", async () => {
    const { owner, operationId, decision, buy } = await scoredDecision("score");
    const scores = new DecisionScoresRepository(getDb(), owner);
    const first = await scoreOf(owner, decision.id);
    expect(first).toMatchObject({ outdated: false, pnlCentavos: 50_000 - 90 });
    expect((await scores.trackRecordStats()).scoredCount).toBe(1);

    await correct(operationId, [{ fillId: buy, price: "31" }]);

    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: true });
    expect((await scores.listMine())[0]).toMatchObject({ outdated: true });
    expect((await scores.trackRecordStats()).scoredCount).toBe(0);
    expect((await scores.dueForUser(LAST)).map((row) => row.id)).toEqual([decision.id]);
    expect(await dueDecisionUserIds(getDb(), LAST)).toContain(owner.id);

    await score();

    const rescored = await scoreOf(owner, decision.id);
    expect(rescored).toMatchObject({ outdated: false, pnlCentavos: 40_000 - 93 });
    expect(rescored?.id).not.toBe(first?.id);
    expect((await scores.trackRecordStats()).scoredCount).toBe(1);
  });

  it("writes no score when the fills are corrected between the read and the insert", async () => {
    const owner = await signIn("score-race");
    const market = await seedMarket();
    const { operationId, fillIds } = await seedOperation(getDb(), owner, [
      stock(market, "buy", "30", S0),
    ]);
    const decision = await recordHeldDecision(owner, market, operationId, fillIds);

    await scoreDueDecisions(
      getDb(),
      { okSessions: [LAST] },
      {
        engine: {
          capabilities: () => realEngine.capabilities(),
          score: async (input) => {
            await correct(operationId, [{ fillId: fillIds[0], price: "31" }]);
            return realEngine.score(input);
          },
        },
      },
    );

    expect(await scoreOf(owner, decision.id)).toBeUndefined();
    const due = await new DecisionScoresRepository(getDb(), owner).dueForUser(LAST);
    expect(due.map((row) => row.id)).toEqual([decision.id]);
  });

  it("outdates the score of a corrected and rescored operation again when it is rolled", async () => {
    const owner = await signIn("score-roll");
    const market = await seedMarket();
    const { sourceId, decide, roll } = await seedRoll(owner, market);
    const decision = await decide(S3);
    const sold = await fillIdOf(owner, sourceId, { side: "sell", ticker: market.call });
    await correct(sourceId, [{ fillId: sold, price: "2" }]);
    await score();
    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: false });

    await roll();

    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: true });
  });

  async function rolledHeldPosition(label: string) {
    const owner = await signIn(label);
    const market = await seedMarket();
    const { sourceId, roll } = await seedRoll(owner, market);
    const heldFillIds = (await (await ledger(owner)).listFills())
      .filter((fill) => fill.operationId === sourceId)
      .map((fill) => fill.id);
    const childId = await roll();
    const carried = await fillIdOf(owner, childId, { side: "buy", ticker: market.underlying });
    const legs = async () => {
      const read = await heldOperationForScoring(getDb(), owner, {
        operationId: sourceId,
        heldFillIds,
        decidedAt: `${S1}T15:00:00.000Z` as never,
        horizonClose: `${LAST}T20:00:00.000Z` as never,
      });
      if (!read.ok) throw new Error(`test setup: ${read.reason}`);
      return read.operation.legs.map((leg) => leg.role).sort();
    };
    return { owner, market, childId, carried, legs };
  }

  it("keeps the carried stock leg after the later operation is ungrouped", async () => {
    const { owner, childId, legs } = await rolledHeldPosition("held-ungroup");

    expect(await (await ledger(owner)).ungroup(childId)).toEqual({ ok: true });

    expect(await legs()).toEqual(["call", "stock"]);
  });

  it("leaves out a stock fill a correction took out of the later operation, until it is grouped back", async () => {
    const { owner, childId, carried, legs } = await rolledHeldPosition("held-take-out");

    expect(await correct(childId, [{ fillId: carried, remove: true }])).toEqual({ status: "ok" });
    expect(await legs()).toEqual(["call"]);

    const series = await seriesByHolding(getDb(), await (await ledger(owner)).listFills());
    const grouped = await (await ledger(owner)).group(childId, [carried], planFor(series));
    expect(grouped).toMatchObject({ ok: true });
    expect(await legs()).toEqual(["call", "stock"]);
  });

  it("outdates again when a fill is grouped into the corrected operation", async () => {
    const { owner, market, operationId, decision, buy } = await scoredDecision("score-group");
    await addStockFill(getDb(), owner, operationId, market.underlying, {
      side: "buy",
      quantity: 1,
      price: "30",
      session: S3,
    });
    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: false });

    await correct(operationId, [{ fillId: buy, price: "31" }]);
    await score();
    await addStockFill(getDb(), owner, operationId, market.underlying, {
      side: "sell",
      quantity: 1,
      price: "33",
      session: S3,
    });

    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: true });
  });

  it("outdates again when the corrected operation is settled", async () => {
    const owner = await signIn("score-settle");
    const market = await seedMarket();
    const { operationId, fillIds } = await seedOperation(getDb(), owner, [
      stock(market, "buy", "30", S0),
      {
        ticker: market.call,
        side: "sell",
        quantity: 100,
        price: "1.5",
        session: S1,
        expiry: EXPIRY,
      },
    ]);
    const decision = await recordHeldDecision(owner, market, operationId, fillIds, S3);
    const sold = await fillIdOf(owner, operationId, { side: "sell", ticker: market.call });
    await correct(operationId, [{ fillId: sold, price: "2" }]);
    await score();
    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: false });

    await confirmSettlementAction({
      portfolioId: (await realPortfolio(getDb(), owner)).id,
      operationId,
      basis: await settlementBasisOf(getDb(), currentUser, operationId),
      choices: [
        {
          ticker: market.call,
          outcome: "assigned",
          price: "32,00",
          costs: "0,00",
          quantity: 100,
          cashSettlementValue: null,
        },
      ],
    });

    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: true });
  });

  it("reaches a decision taken before a roll when the later operation is corrected", async () => {
    const owner = await signIn("score-ancestor");
    const market = await seedMarket();
    const { decide, roll } = await seedRoll(owner, market);
    const decision = await decide();
    const childId = await roll();
    await score();
    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: false });
    const carried = await fillIdOf(owner, childId, { side: "buy", ticker: market.underlying });

    await correct(childId, [{ fillId: carried, price: "31" }]);

    expect(await scoreOf(owner, decision.id)).toMatchObject({ outdated: true });
  });

  it("no longer counts a held fill taken out of the operation", async () => {
    const owner = await signIn("score-taken-out");
    const market = await seedMarket();
    const { operationId, fillIds } = await seedOperation(getDb(), owner, [
      stock(market, "buy", "30", S0),
      stock(market, "buy", "30", S0, 50),
    ]);
    const read = () =>
      heldOperationForScoring(getDb(), owner, {
        operationId,
        heldFillIds: fillIds,
        decidedAt: `${S1}T15:00:00.000Z` as never,
        horizonClose: `${LAST}T20:00:00.000Z` as never,
      });
    expect(await read()).toMatchObject({ operation: { legs: [{ quantity: 150 }] } });

    await correct(operationId, [{ fillId: fillIds[1], remove: true }]);

    expect(await read()).toMatchObject({ operation: { legs: [{ quantity: 100 }] } });
  });
});

describe("confirming a settlement", () => {
  it("refuses fills corrected since the proposal was read, writing nothing", async () => {
    const owner = await signIn("settle-stale");
    const market = await seedMarket();
    const { operationId, fillIds } = await seedOperation(getDb(), owner, [
      stock(market, "buy", "30", S0),
    ]);
    const repository = await ledger(owner);
    const read = (await repository.listFills()).filter((fill) => fill.operationId === operationId);
    const basis = ledgerBasis({ status: "open", closedAt: null }, read);
    await correct(operationId, [{ fillId: fillIds[0], quantity: "60" }]);
    const before = await snapshot(owner, operationId);

    expect(await repository.settle(operationId, basis, [], EXPIRY)).toEqual({
      ok: false,
      reason: "conflict",
    });
    expect(await snapshot(owner, operationId)).toEqual(before);
  });
});

async function record(
  ticker: Ticker,
  side: "buy" | "sell",
  price: string,
  session: SessionDate,
): Promise<string> {
  if (!currentUser) throw new Error("test setup: no session");
  const owner = currentUser;
  const portfolioId = (await realPortfolio(getDb(), owner)).id;
  const input = { portfolioId, ticker, side, quantity: "100", price, session, costs: "0,00" };
  expect(await recordFillAction(input)).toEqual({ status: "ok" });
  const loose = (await (await ledger(owner)).listFills()).filter(
    (fill) =>
      fill.operationId === null &&
      fill.ticker === ticker &&
      fill.side === side &&
      fill.session === session,
  );
  if (loose.length !== 1 || !loose[0]) throw new Error("test setup: fill not recorded");
  return loose[0].id;
}

async function group(fillIds: string[], operationId: string | null) {
  if (!currentUser) throw new Error("test setup: no session");
  const portfolioId = (await realPortfolio(getDb(), currentUser)).id;
  return groupFillsAction({ portfolioId, fillIds, operationId });
}

async function pendingOf(owner: CurrentUser, operationId: string) {
  const db = getDb();
  const model = await loadPortfolio(db, owner, await realPortfolio(db, owner), nowInstant());
  const pending = model.pendingSettlements.find((entry) => entry.operation.id === operationId);
  if (!pending) throw new Error("test setup: nothing pending");
  return pending;
}

describe("a pending operation takes a fill (#555)", () => {
  it("corrects a sale recorded on the wrong date and closes with the right one", async () => {
    const owner = await signIn("wrong-date");
    const market = await seedMarket();
    const bought = await record(market.call, "buy", "1,50", S0);
    const wrong = await record(market.call, "sell", "2,00", S1);
    expect(await group([bought, wrong], null)).toEqual({ status: "ok" });
    const [operation] = await (await ledger(owner)).listOperations();
    if (!operation) throw new Error("test setup: no operation");
    expect(operation.status).toBe("closed");

    expect(await correct(operation.id, [{ fillId: wrong, remove: true }])).toEqual({
      status: "ok",
    });
    expect(await snapshot(owner, operation.id)).toMatchObject({
      pending: true,
      operation: { status: "open" },
    });

    const right = await record(market.call, "sell", "2,00", S2);
    expect(await group([right], operation.id)).toEqual({ status: "ok" });
    expect(await snapshot(owner, operation.id)).toMatchObject({
      pending: false,
      operation: { status: "closed", closedAt: S2 },
      realized: { kind: "realized", value: 5_000 },
    });
  });
});

async function shortCall(owner: CurrentUser, ticker: Ticker) {
  const { operationId } = await seedOperation(getDb(), owner, [
    { ticker, side: "sell", quantity: 100, price: "1.5", session: S1, expiry: EXPIRY },
  ]);
  return operationId;
}

async function confirmWith(operationId: string, basis: string, ticker: Ticker) {
  if (!currentUser) throw new Error("test setup: no session");
  return confirmSettlementAction({
    portfolioId: (await realPortfolio(getDb(), currentUser)).id,
    operationId,
    basis,
    choices: [
      {
        ticker,
        outcome: "expired_worthless",
        price: "40,00",
        costs: "",
        quantity: 100,
        cashSettlementValue: null,
      },
    ],
  });
}

describe("a settlement dialog open since before a fill (#555)", () => {
  it.each([
    { label: "closes the operation", stockOnly: false },
    { label: "leaves the option quantity unchanged", stockOnly: true },
  ])("is refused when the fill $label, writing nothing", async ({ stockOnly }) => {
    const owner = await signIn("stale-dialog");
    const market = await seedMarket();
    const operationId = await shortCall(owner, market.otherCall);
    const { basis } = await pendingOf(owner, operationId);
    const added = stockOnly
      ? await record(market.underlying, "buy", "30,00", S2)
      : await record(market.otherCall, "buy", "0,50", S2);
    expect(await group([added], operationId)).toEqual({ status: "ok" });
    const before = await snapshot(owner, operationId);
    revalidatePath.mockClear();

    expect(await confirmWith(operationId, basis, market.otherCall)).toEqual({
      status: "error",
      error: "conflict",
    });
    expect(await snapshot(owner, operationId)).toEqual(before);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("answers not found for another user's operation", async () => {
    const owner = await signIn("stale-owner");
    const market = await seedMarket();
    const operationId = await shortCall(owner, market.otherCall);
    const { basis } = await pendingOf(owner, operationId);
    await signIn("stale-intruder");

    expect(await confirmWith(operationId, basis, market.otherCall)).toEqual({
      status: "error",
      error: "not_found",
    });
    currentUser = owner;
    expect((await snapshot(owner, operationId)).operation.status).toBe("open");
  });

  it("closes on the session of a stock fill made after the expiry", async () => {
    const owner = await signIn("late-stock");
    const market = await seedMarket();
    const operationId = await shortCall(owner, market.otherCall);
    const bought = await record(market.underlying, "buy", "35,00", LAST);
    expect(await group([bought], operationId)).toEqual({ status: "ok" });
    const { basis } = await pendingOf(owner, operationId);

    expect(await confirmWith(operationId, basis, market.otherCall)).toEqual({ status: "ok" });
    expect((await snapshot(owner, operationId)).operation).toMatchObject({
      status: "expired",
      closedAt: LAST,
    });
  });
});

describe("previewing a correction", () => {
  it("says the operation was pending settlement before", async () => {
    const owner = await signIn("pending-before");
    const market = await seedMarket();
    const { operationId } = await seedOperation(getDb(), owner, [
      {
        ticker: market.call,
        side: "sell",
        quantity: 100,
        price: "1.5",
        session: S1,
        expiry: EXPIRY,
      },
    ]);
    const sold = await fillIdOf(owner, operationId, { side: "sell", ticker: market.call });

    expect(await preview(operationId, [{ fillId: sold, price: "2" }])).toMatchObject({
      status: "ok",
      preview: {
        before: { status: "open", pendingSettlement: true },
        after: { status: "open", pendingSettlement: true },
      },
    });
  });

  it("records the portfolio read once the operation is found, and not otherwise", async () => {
    const owner = await signIn("access");
    const market = await seedMarket();
    const { operationId } = await seedOperation(getDb(), owner, [stock(market, "buy", "30", S0)]);
    recordAccess.mockClear();

    await preview("no-such-operation", []);
    expect(recordAccess).not.toHaveBeenCalled();

    await preview(operationId, []);
    expect(recordAccess).toHaveBeenCalledExactlyOnceWith("portfolio_read");
  });
});

describe("isolation of corrections", () => {
  it("never lets another user, another portfolio or another operation's fill through", async () => {
    const owner = await signIn("owner");
    const market = await seedMarket();
    const db = getDb();
    const { operationId } = await seedOperation(db, owner, [
      stock(market, "buy", "30", S0),
      stock(market, "sell", "35", S2),
    ]);
    const buy = await fillIdOf(owner, operationId, { side: "buy", ticker: market.underlying });
    const other = await seedOperation(db, owner, [stock(market, "buy", "30", S3)]);
    const before = await snapshot(owner, operationId);
    const ownerPortfolio = (await realPortfolio(db, owner)).id;
    const paper = await paperPortfolio(db, owner);
    const edits = [{ fillId: buy, price: "1" }];
    const seen = await preview(operationId, edits);
    if (seen.status !== "ok") throw new Error("test setup: preview refused");
    const basis = seen.preview.basis;
    const notFound = { status: "error", error: "not_found" };

    expect(await preview(operationId, edits, paper.id)).toEqual(notFound);
    expect(
      await correctOperationAction({ portfolioId: paper.id, operationId, edits, basis }),
    ).toEqual(notFound);
    expect(await preview(operationId, [{ fillId: other.fillIds[0], remove: true }])).toEqual({
      status: "error",
      error: "invalid_input",
    });

    const intruder = await signIn("intruder");
    const intruderPortfolio = (await realPortfolio(db, intruder)).id;
    for (const portfolioId of [ownerPortfolio, intruderPortfolio]) {
      expect(await preview(operationId, edits, portfolioId)).toEqual(notFound);
      expect(await correctOperationAction({ portfolioId, operationId, edits, basis })).toEqual(
        notFound,
      );
    }
    const scoped = new PortfolioRepository(
      db,
      intruder,
      await new PortfoliosRepository(db, intruder).real(),
    );
    expect(
      await scoped.correct(operationId, basis, () => ({ ok: false, reason: "empty" })),
    ).toEqual({ ok: false, reason: "not_found" });

    currentUser = owner;
    expect(await snapshot(owner, operationId)).toEqual(before);
  });

  it("refuses an archived paper portfolio", async () => {
    const owner = await signIn("archived");
    const market = await seedMarket();
    const paper = await paperPortfolio(getDb(), owner);
    const { operationId } = await seedOperation(
      getDb(),
      owner,
      [stock(market, "buy", "30", S0), stock(market, "sell", "35", S2)],
      paper,
    );
    await new PortfoliosRepository(getDb(), owner).archive(paper);

    expect(await preview(operationId, [], paper.id)).toEqual({
      status: "error",
      error: "not_found",
    });
  });
});
