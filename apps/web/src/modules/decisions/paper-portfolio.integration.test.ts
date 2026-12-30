import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  confidenceSchema,
  tickerSchema,
  type AnalysisInputs,
  type DecimalString,
  type Ticker,
} from "@fetha/contracts";
import type { Score } from "@fetha/engine";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { addStockFill, seedStockOperation } from "@/db/test/held-operation";
import { paperPortfolio, realLedger, realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";
import { PortfolioRepository } from "@/modules/portfolio/portfolio-repository";
import { PortfoliosRepository } from "@/modules/portfolio/portfolios-repository";
import { fills, operations } from "@/modules/portfolio/schema";

import { DecisionScoresRepository, type NewDecisionScore } from "./decision-scores-repository";
import {
  analysisRequests,
  analysisResults,
  analysisScores,
  decisions,
  decisionScores,
} from "./schema";

let currentUser: CurrentUser | null = null;

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));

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

const { recordDecisionAction } = await import("./actions");
const { requestAnalysis } = await import("./analysis-service");
const { deletePaperPortfolioAction } = await import("./paper-portfolio-actions");
const { DecisionsRepository } = await import("./decisions-repository");

const createdEmails: string[] = [];

afterEach(async () => {
  currentUser = null;
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
});

async function signUp(label: string): Promise<CurrentUser> {
  const email = `fetha-paper-decisions-${label}-${crypto.randomUUID()}@example.com`;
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
    .returning({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
    });
  if (!row) throw new Error("failed to insert test user");
  return row;
}

function randomTicker(): Ticker {
  return tickerSchema.parse(
    `DP${crypto.randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`,
  );
}

async function heldPaperOperation(owner: CurrentUser) {
  const paper = await paperPortfolio(getDb(), owner);
  const seeded = await seedStockOperation(
    getDb(),
    owner,
    randomTicker(),
    [{ side: "buy", quantity: 100, price: "20.00", session: "2031-06-02" }],
    paper,
  );
  return { paper, ...seeded };
}

function hold(operationId: string) {
  return {
    originKind: "held_operation" as const,
    targetId: operationId,
    kind: "hold" as const,
    rationale: "Simulando a tese",
    claim: { kind: "operation_pnl_positive" as const },
    confidence: confidenceSchema.parse("0.6"),
    horizon: "2031-06-15",
  };
}

function scored(decisionId: string, claimHeld: boolean): NewDecisionScore {
  return {
    decisionId,
    score: {
      pnl: null,
      maxLoss: null,
      normalizedPnl: null,
      thesis: { claim: null },
      counterfactualPnl: null,
      notes: [],
      provenance: { engineVersion: "test-1", computedAt: "2031-06-15T21:00:00.000Z" },
    } as unknown as Score,
    pnlCentavos: null,
    maxLossCentavos: null,
    maxLossUnbounded: false,
    normalizedPnl: null,
    claimHeld,
    brier: (claimHeld ? "0.16" : "0.36") as DecimalString,
    stamp: { scoredAt: new Date().toISOString(), fillsRevisedAt: null },
    counterfactualPnlCentavos: null,
    engineVersion: "test-1",
  };
}

describe("decisions on paper operations (docs/adr/0085 'Paper decisions are scored apart')", () => {
  it("records the paper kind and scores it in its own track record, never the real one", async () => {
    const owner = await signUp("track");
    currentUser = owner;
    const paperOperation = await heldPaperOperation(owner);
    const realOperation = await seedStockOperation(getDb(), owner, randomTicker(), [
      { side: "buy", quantity: 100, price: "20.00", session: "2031-06-02" },
    ]);

    expect((await recordDecisionAction(hold(paperOperation.operationId))).status).toBe("ok");
    expect((await recordDecisionAction(hold(realOperation.operationId))).status).toBe("ok");
    const mine = await new DecisionsRepository(getDb(), owner).listMine();
    const paperDecision = mine.find(
      (decision) => decision.operationId === paperOperation.operationId,
    );
    const realDecision = mine.find(
      (decision) => decision.operationId === realOperation.operationId,
    );
    expect(paperDecision?.inputs).toMatchObject({ portfolioKind: "paper" });
    expect(realDecision?.inputs).toMatchObject({ portfolioKind: "real" });
    if (!paperDecision || !realDecision) throw new Error("unreachable");

    const scores = new DecisionScoresRepository(getDb(), owner);
    await scores.insertIfAbsent(scored(paperDecision.id, false));
    await scores.insertIfAbsent(scored(realDecision.id, true));

    const real = await scores.trackRecordStats("real");
    const paper = await scores.trackRecordStats("paper");
    expect([real.scoredCount, real.claimsHeldCount, real.meanBrier]).toEqual([1, 1, "0.1600"]);
    expect([paper.scoredCount, paper.claimsHeldCount, paper.meanBrier]).toEqual([1, 0, "0.3600"]);
    expect(await scores.trackRecordStats()).toEqual(real);
  });

  it("user B cannot decide on user A's paper operation", async () => {
    const a = await signUp("decide-a");
    const b = await signUp("decide-b");
    const { operationId } = await heldPaperOperation(a);

    currentUser = b;
    expect(await recordDecisionAction(hold(operationId))).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await new DecisionsRepository(getDb(), a).listMine()).toEqual([]);
    expect(await new DecisionsRepository(getDb(), b).listMine()).toEqual([]);
  });
});

describe("backdated studies (docs/adr/0092 'Hindsight: backdated operations are studies')", () => {
  it("refuses a journal decision and a held-operation analysis on an operation holding a backdated fill", async () => {
    const owner = await signUp("backdated");
    currentUser = owner;
    const { operationId } = await heldPaperOperation(owner);
    await getDb()
      .update(fills)
      .set({ source: "paper_backdated" })
      .where(eq(fills.operationId, operationId));

    expect(await recordDecisionAction(hold(operationId))).toEqual({
      status: "error",
      error: "backdated_study",
    });
    expect(await new DecisionsRepository(getDb(), owner).listMine()).toEqual([]);

    let asked = false;
    const result = await requestAnalysis(
      {
        db: getDb(),
        user: owner,
        client: {
          analyze() {
            asked = true;
            return Promise.reject(new Error("a backdated study never reaches the model"));
          },
        },
        model: "claude-sonnet-5-5",
        family: "sonnet",
      },
      { subjectKind: "held_operation", subjectId: operationId },
    );
    expect(result).toEqual({ status: "backdated_study" });
    expect(asked).toBe(false);
    expect(
      await getDb()
        .select({ id: analysisRequests.id })
        .from(analysisRequests)
        .where(eq(analysisRequests.userId, owner.id)),
    ).toEqual([]);
  });

  it("still refuses a decision once a forward paper fill joins the backdated study", async () => {
    const owner = await signUp("backdated-joined");
    currentUser = owner;
    const { operationId } = await heldPaperOperation(owner);
    const [operation] = await getDb()
      .select({ underlying: operations.underlying })
      .from(operations)
      .where(eq(operations.id, operationId));
    if (!operation) throw new Error("setup: no operation");
    await getDb()
      .update(fills)
      .set({ source: "paper_backdated" })
      .where(eq(fills.operationId, operationId));
    await addStockFill(getDb(), owner, operationId, tickerSchema.parse(operation.underlying), {
      side: "sell",
      quantity: 50,
      price: "21.00",
      session: "2031-06-03",
    });

    expect(await recordDecisionAction(hold(operationId))).toEqual({
      status: "error",
      error: "backdated_study",
    });
  });
});

// A held-operation analysis with its result and score, rows only: the delete reads none of their
// content.
async function analysedOperation(owner: CurrentUser, operationId: string): Promise<string> {
  const db = getDb();
  const [request] = await db
    .insert(analysisRequests)
    .values({
      userId: owner.id,
      subjectKind: "held_operation",
      subjectId: operationId,
      inputs: { subject: "held_operation" } as unknown as AnalysisInputs,
      promptVersion: "analysis@1",
      model: "claude-sonnet-5-5",
    })
    .returning({ id: analysisRequests.id });
  if (!request) throw new Error("failed to insert analysis request");
  await db.insert(analysisResults).values({
    userId: owner.id,
    requestId: request.id,
    outcome: "rejected",
    reason: { kind: "refusal" },
  });
  await db.insert(analysisScores).values({
    userId: owner.id,
    requestId: request.id,
    unscorableReason: "no_claim",
    engineVersion: "test-1",
  });
  return request.id;
}

async function analysisRows(requestId: string): Promise<number[]> {
  const db = getDb();
  return [
    (await db.select().from(analysisRequests).where(eq(analysisRequests.id, requestId))).length,
    (await db.select().from(analysisResults).where(eq(analysisResults.requestId, requestId)))
      .length,
    (await db.select().from(analysisScores).where(eq(analysisScores.requestId, requestId))).length,
  ];
}

describe("deletePaperPortfolioAction (docs/adr/0085 'Rename, archive, delete')", () => {
  it("hard-deletes the paper portfolio with its fills, operations and journal decisions", async () => {
    const db = getDb();
    const owner = await signUp("delete");
    currentUser = owner;
    const { paper, operationId, fillIds } = await heldPaperOperation(owner);
    const realOperation = await seedStockOperation(db, owner, randomTicker(), [
      { side: "buy", quantity: 100, price: "20.00", session: "2031-06-02" },
    ]);
    expect((await recordDecisionAction(hold(operationId))).status).toBe("ok");
    expect((await recordDecisionAction(hold(realOperation.operationId))).status).toBe("ok");
    const [paperDecision] = (await new DecisionsRepository(db, owner).listMine()).filter(
      (decision) => decision.operationId === operationId,
    );
    if (!paperDecision) throw new Error("fixture setup failed");
    await new DecisionScoresRepository(db, owner).insertIfAbsent(scored(paperDecision.id, true));

    expect(await deletePaperPortfolioAction({ portfolioId: paper.id })).toEqual({ status: "ok" });

    expect(await new PortfoliosRepository(db, owner).resolve(paper.id)).toBeNull();
    expect(await db.select().from(fills).where(inArray(fills.id, fillIds))).toEqual([]);
    expect(await db.select().from(operations).where(eq(operations.id, operationId))).toEqual([]);
    expect(await db.select().from(decisions).where(eq(decisions.id, paperDecision.id))).toEqual([]);
    expect(
      await db.select().from(decisionScores).where(eq(decisionScores.decisionId, paperDecision.id)),
    ).toEqual([]);
    expect(
      (await new DecisionsRepository(db, owner).listMine()).map((decision) => decision.operationId),
    ).toEqual([realOperation.operationId]);
    expect(await (await realLedger(db, owner)).listOperations()).toHaveLength(1);
  });

  it("deletes this user's analyses of the deleted operations, keeping the real one's", async () => {
    const db = getDb();
    const owner = await signUp("delete-analyses");
    currentUser = owner;
    const { paper, operationId } = await heldPaperOperation(owner);
    const realOperation = await seedStockOperation(db, owner, randomTicker(), [
      { side: "buy", quantity: 100, price: "20.00", session: "2031-06-02" },
    ]);
    const paperAnalysis = await analysedOperation(owner, operationId);
    const realAnalysis = await analysedOperation(owner, realOperation.operationId);

    expect(await deletePaperPortfolioAction({ portfolioId: paper.id })).toEqual({ status: "ok" });

    expect(await analysisRows(paperAnalysis)).toEqual([0, 0, 0]);
    expect(await analysisRows(realAnalysis)).toEqual([1, 1, 1]);
  });

  it("refuses the real portfolio and another user's paper portfolio", async () => {
    const db = getDb();
    const a = await signUp("delete-a");
    const b = await signUp("delete-b");
    const { paper } = await heldPaperOperation(a);

    currentUser = a;
    expect(
      await deletePaperPortfolioAction({ portfolioId: (await realPortfolio(db, a)).id }),
    ).toEqual({ status: "error", error: "not_found" });

    currentUser = b;
    expect(await deletePaperPortfolioAction({ portfolioId: paper.id })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await new PortfolioRepository(db, a, paper).listOperations()).toHaveLength(1);
  });
});
