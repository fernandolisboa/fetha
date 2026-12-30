import { afterEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import {
  B3_DEFAULT_COST_MODEL,
  centavosSchema,
  decimalStringSchema,
  quantitySchema,
  rebalanceTargetSchema,
  sessionDateSchema,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import { engine, type RebalanceProposal } from "@fetha/engine";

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
import { importedFill } from "@/db/test/imported-fill";
import { paperPortfolio, realLedger, realPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";
import { accessLog } from "@/modules/audit/schema";

import { fills, rebalanceProposals, rebalanceTargets } from "../schema";
import type { TargetForm } from "./target-form";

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

const {
  applyRebalanceProposalAction,
  executeRebalanceProposalAction,
  ignoreRebalanceProposalAction,
  previewRebalanceAction,
  removeRebalanceTargetAction,
  saveRebalanceTargetAction,
} = await import("./actions");
const { evaluateRebalances } = await import("./evaluate-rebalances");
const { getMyRebalanceInbox, getMyRebalanceTarget } = await import("./queries");
const { RebalanceProposalsRepository } = await import("./proposals-repository");
const { RebalanceTargetsRepository } = await import("./targets-repository");
const { PortfoliosRepository } = await import("../portfolios-repository");

const createdEmails: string[] = [];
const seededMarkets: PaperMarket[] = [];

afterEach(async () => {
  currentUser = null;
  vi.useRealTimers();
  const db = getDb();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(db, email);
  }
  for (const market of seededMarkets.splice(0)) {
    await market.cleanup();
  }
});

async function signUp(label: string): Promise<CurrentUser> {
  const email = `fetha-rebalance-${label}-${crypto.randomUUID()}@example.com`;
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

interface TwoTickerMarket {
  first: Ticker;
  second: Ticker;
  sessions: SessionDate[];
}

// Two shares at R$ 30,00 over the same ten 1988 sessions (`seedPaperMarket`).
async function seedTwoTickers(): Promise<TwoTickerMarket> {
  const first = await seedPaperMarket(getDb(), randomUnderlying("R"), () => []);
  seededMarkets.push(first);
  const second = await seedPaperMarket(getDb(), randomUnderlying("Q"), () => []);
  seededMarkets.push(second);
  return {
    first: first.underlying,
    second: second.underlying,
    sessions: first.sessions.map((session) => sessionDateSchema.parse(session)),
  };
}

function form(market: TwoTickerMarket, overrides: Partial<TargetForm> = {}): TargetForm {
  return {
    assets: [
      { ticker: market.first, percent: "50" },
      { ticker: market.second, percent: "50" },
    ],
    cashPercent: "0",
    calendar: "monthly",
    bandPercent: "",
    minimumTrade: "",
    mode: "sell_and_buy",
    lots: "round_lot_and_fractional",
    ...overrides,
  };
}

async function proposalRows(portfolioId: string) {
  return getDb()
    .select()
    .from(rebalanceProposals)
    .where(eq(rebalanceProposals.portfolioId, portfolioId))
    .orderBy(rebalanceProposals.session);
}

async function paperFill(
  owner: CurrentUser,
  portfolioId: string,
  fill: { ticker: Ticker; side: "buy" | "sell"; quantity: number; session: SessionDate },
): Promise<void> {
  await getDb().insert(fills).values({
    userId: owner.id,
    portfolioId,
    ticker: fill.ticker,
    assetClass: "stock",
    side: fill.side,
    quantity: fill.quantity,
    price: "30.00",
    session: fill.session,
    source: "paper",
  });
}

async function buyProposal(ticker: Ticker): Promise<RebalanceProposal> {
  const proposed = await engine.proposeRebalance({
    assets: [
      {
        ticker,
        held: 0,
        price: decimalStringSchema.parse("30.00"),
        roundLot: quantitySchema.parse(1),
        targetWeight: decimalStringSchema.parse("1"),
      },
    ],
    cash: centavosSchema.parse(300_000),
    cashWeight: decimalStringSchema.parse("0"),
    policy: {
      band: decimalStringSchema.parse("0"),
      minimumTrade: centavosSchema.parse(0),
      mode: "sell_and_buy",
      lots: "round_lot_and_fractional",
    },
    costModel: B3_DEFAULT_COST_MODEL,
  });
  if (!proposed.ok) throw new Error("test setup: the engine refused the proposal");
  return proposed.value;
}

describe("the nightly rebalance step (docs/adr/0093 'When a proposal is due')", () => {
  it("stores one calendar proposal on the period's first session, idempotently, and none mid-period", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("calendar");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    expect(await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) })).toEqual({
      status: "ok",
    });
    const [first, second] = market.sessions;
    if (!first || !second) throw new Error("test setup: sessions missing");

    await evaluateRebalances(getDb(), first);
    await evaluateRebalances(getDb(), first);
    await evaluateRebalances(getDb(), second);

    const rows = await proposalRows(paper.id);
    expect(rows.map(({ session, trigger, status }) => ({ session, trigger, status }))).toEqual([
      { session: first, trigger: "calendar", status: "open" },
    ]);
    const trades = (rows[0]?.proposal as RebalanceProposal).trades;
    expect(trades.map(({ ticker, side }) => ({ ticker, side }))).toEqual(
      expect.arrayContaining([
        { ticker: market.first, side: "buy" },
        { ticker: market.second, side: "buy" },
      ]),
    );
    expect(trades).toHaveLength(2);
  });

  it("catches up a calendar whose period's first session was missed, once, idempotently", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("calendar-catch-up");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    await getDb()
      .update(rebalanceTargets)
      .set({ lastCalendarCheckSession: "1988-02-26" })
      .where(eq(rebalanceTargets.portfolioId, paper.id));
    const [, second, third] = market.sessions;
    if (!second || !third) throw new Error("test setup: sessions missing");

    await evaluateRebalances(getDb(), second);
    await evaluateRebalances(getDb(), second);
    await evaluateRebalances(getDb(), third);

    expect(
      (await proposalRows(paper.id)).map(({ session, trigger, status }) => ({
        session,
        trigger,
        status,
      })),
    ).toEqual([{ session: second, trigger: "calendar", status: "open" }]);
    const [target] = await getDb()
      .select()
      .from(rebalanceTargets)
      .where(eq(rebalanceTargets.portfolioId, paper.id));
    expect(target?.lastCalendarCheckSession).toBe(second);
  });

  it("stores a calendar proposal and its check together, so a failed check leaves neither", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("calendar-atomic");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    const [first, second] = market.sessions;
    if (!first || !second) throw new Error("test setup: sessions missing");
    const failing = vi
      .spyOn(RebalanceTargetsRepository.prototype, "markCalendarChecked")
      .mockRejectedValueOnce(new Error("connection lost"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect((await evaluateRebalances(getDb(), first)).errors).toBe(1);
    expect(await proposalRows(paper.id)).toEqual([]);
    failing.mockRestore();
    logged.mockRestore();

    expect((await evaluateRebalances(getDb(), second)).proposalsWritten).toBe(1);
    expect((await proposalRows(paper.id)).map(({ session }) => session)).toEqual([second]);
  });

  it("records the calendar check on an empty result too, and resets it only when the calendar changes", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("calendar-marker");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const cashOnly = form(market, {
      assets: [{ ticker: market.first, percent: "0" }],
      cashPercent: "100",
    });
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: cashOnly });
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");
    const marker = async () =>
      (
        await getDb()
          .select({ session: rebalanceTargets.lastCalendarCheckSession })
          .from(rebalanceTargets)
          .where(eq(rebalanceTargets.portfolioId, paper.id))
      )[0]?.session;

    expect((await evaluateRebalances(getDb(), first)).empty).toBe(1);
    expect(await marker()).toBe(first);

    await saveRebalanceTargetAction({
      portfolioId: paper.id,
      form: { ...cashOnly, minimumTrade: "10,00" },
    });
    expect(await marker()).toBe(first);

    await saveRebalanceTargetAction({
      portfolioId: paper.id,
      form: { ...cashOnly, calendar: "quarterly" },
    });
    expect(await marker()).toBeNull();
  });

  it("re-proposes the period's calendar rebalance the next night when a same-calendar edit superseded it", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("calendar-edit");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    const [first, second] = market.sessions;
    if (!first || !second) throw new Error("test setup: sessions missing");
    await evaluateRebalances(getDb(), first);

    await saveRebalanceTargetAction({
      portfolioId: paper.id,
      form: form(market, {
        assets: [
          { ticker: market.first, percent: "70" },
          { ticker: market.second, percent: "30" },
        ],
      }),
    });
    const [target] = await getDb()
      .select({ session: rebalanceTargets.lastCalendarCheckSession })
      .from(rebalanceTargets)
      .where(eq(rebalanceTargets.portfolioId, paper.id));
    expect(target?.session).toBeNull();

    expect((await evaluateRebalances(getDb(), second)).proposalsWritten).toBe(1);
    expect(
      (await proposalRows(paper.id)).map(({ session, trigger, status }) => ({
        session,
        trigger,
        status,
      })),
    ).toEqual([
      { session: first, trigger: "calendar", status: "superseded" },
      { session: second, trigger: "calendar", status: "open" },
    ]);
  });

  it("checks a band nightly, one proposal per session, the newer superseding the older", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("band");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({
      portfolioId: paper.id,
      form: form(market, { calendar: "none", bandPercent: "5" }),
    });
    const [, second, third] = market.sessions;
    if (!second || !third) throw new Error("test setup: sessions missing");

    await evaluateRebalances(getDb(), second);
    await evaluateRebalances(getDb(), second);
    expect((await proposalRows(paper.id)).map(({ trigger }) => trigger)).toEqual(["band"]);

    await evaluateRebalances(getDb(), third);
    const rows = await proposalRows(paper.id);
    expect(rows.map(({ session, status }) => ({ session, status }))).toEqual([
      { session: second, status: "superseded" },
      { session: third, status: "open" },
    ]);
  });

  it("stores nothing for a proposal without trades, nor for an archived portfolio", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("empty");
    currentUser = owner;
    const onTarget = await paperPortfolio(getDb(), owner, "Caixa");
    await saveRebalanceTargetAction({
      portfolioId: onTarget.id,
      form: form(market, {
        assets: [{ ticker: market.first, percent: "0" }],
        cashPercent: "100",
      }),
    });
    const archived = await paperPortfolio(getDb(), owner, "Arquivada");
    await saveRebalanceTargetAction({ portfolioId: archived.id, form: form(market) });
    expect((await new PortfoliosRepository(getDb(), owner).archive(archived)).ok).toBe(true);
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");

    await evaluateRebalances(getDb(), first);

    expect(await proposalRows(onTarget.id)).toEqual([]);
    expect(await proposalRows(archived.id)).toEqual([]);
  });
});

describe("resolving a proposal (docs/adr/0093 '/sinais and the actions')", () => {
  it("Aplicar writes the trades as paper fills at the reference close and resolves it once", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("apply");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");
    await evaluateRebalances(getDb(), first);
    const [row] = await proposalRows(paper.id);
    if (!row) throw new Error("test setup: no proposal");
    afterCloseOf(first);

    const inbox = await getMyRebalanceInbox();
    expect(inbox.map((entry) => entry.record.id)).toEqual([row.id]);
    expect(inbox[0]?.taxWarning).toBeNull();

    expect(await applyRebalanceProposalAction({ proposalId: row.id })).toEqual({
      status: "ok",
      portfolioId: paper.id,
    });
    const written = await getDb()
      .select()
      .from(fills)
      .where(and(eq(fills.portfolioId, paper.id), eq(fills.userId, owner.id)));
    const trades = (row.proposal as RebalanceProposal).trades;
    expect(
      written
        .map(({ ticker, side, quantity, price, source, session, operationId }) => ({
          ticker,
          side,
          quantity,
          price,
          source,
          session,
          operationId,
        }))
        .sort((a, b) => a.ticker.localeCompare(b.ticker)),
    ).toEqual(
      trades
        .map((trade) => ({
          ticker: trade.ticker,
          side: trade.side,
          quantity: trade.quantity,
          price: "30.000000",
          source: "paper",
          session: first,
          operationId: null,
        }))
        .sort((a, b) => a.ticker.localeCompare(b.ticker)),
    );
    expect((await proposalRows(paper.id))[0]?.status).toBe("applied");
    expect(await applyRebalanceProposalAction({ proposalId: row.id })).toEqual({
      status: "error",
      error: "not_found",
    });
  });

  it("Aplicar is refused on an archived paper portfolio, and Ignorar resolves without fills", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("archived");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");
    await evaluateRebalances(getDb(), first);
    const [row] = await proposalRows(paper.id);
    if (!row) throw new Error("test setup: no proposal");
    afterCloseOf(first);
    await new PortfoliosRepository(getDb(), owner).archive(paper);

    expect(await applyRebalanceProposalAction({ proposalId: row.id })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await ignoreRebalanceProposalAction(row.id)).toEqual({ status: "ok" });
    expect((await proposalRows(paper.id))[0]?.status).toBe("ignored");
    expect(await getDb().select().from(fills).where(eq(fills.portfolioId, paper.id))).toEqual([]);
  });

  it("Executei records the user's own real fills and resolves the proposal as executed", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("execute");
    currentUser = owner;
    const real = await realPortfolio(getDb(), owner);
    const [, second] = market.sessions;
    if (!second) throw new Error("test setup: sessions missing");
    await new RebalanceProposalsRepository(getDb(), owner).record(real, {
      session: second,
      trigger: "calendar",
      proposal: await buyProposal(market.first),
    });
    const [row] = await proposalRows(real.id);
    if (!row) throw new Error("test setup: no proposal");
    afterCloseOf(second);

    const inbox = await getMyRebalanceInbox();
    expect(inbox[0]?.taxWarning).toMatchObject({ proposalSales: 0, exceeds: false });

    expect(
      await executeRebalanceProposalAction({
        proposalId: row.id,
        session: second,
        fills: [
          { ticker: market.first, side: "buy", quantity: "50", price: "30,10", costs: "1,00" },
        ],
      }),
    ).toEqual({ status: "ok", portfolioId: real.id });
    const written = await getDb().select().from(fills).where(eq(fills.portfolioId, real.id));
    expect(
      written.map(({ ticker, side, quantity, price, costsCentavos, source }) => ({
        ticker,
        side,
        quantity,
        price,
        costsCentavos,
        source,
      })),
    ).toEqual([
      {
        ticker: market.first,
        side: "buy",
        quantity: 50,
        price: "30.100000",
        costsCentavos: 100,
        source: "manual",
      },
    ]);
    expect((await proposalRows(real.id))[0]?.status).toBe("executed");
  });

  it("Executei asks for a blank cost and writes nothing; a trade left out needs none", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("execute-blank-costs");
    currentUser = owner;
    const real = await realPortfolio(getDb(), owner);
    const [, second] = market.sessions;
    if (!second) throw new Error("test setup: sessions missing");
    await new RebalanceProposalsRepository(getDb(), owner).record(real, {
      session: second,
      trigger: "calendar",
      proposal: await buyProposal(market.first),
    });
    const [row] = await proposalRows(real.id);
    if (!row) throw new Error("test setup: no proposal");
    afterCloseOf(second);
    const trade = { ticker: market.first, side: "buy", price: "30,10" };
    const execute = (rows: { quantity: string; costs: string }[]) =>
      executeRebalanceProposalAction({
        proposalId: row.id,
        session: second,
        fills: rows.map((fill) => ({ ...trade, ...fill })),
      });
    const written = () => getDb().select().from(fills).where(eq(fills.portfolioId, real.id));

    expect(await execute([{ quantity: "50", costs: "" }])).toEqual({
      status: "error",
      error: "costs_required",
    });
    expect(await written()).toEqual([]);
    expect((await proposalRows(real.id))[0]?.status).toBe("open");

    expect(
      await execute([
        { quantity: "50", costs: "0" },
        { quantity: "0", costs: "" },
      ]),
    ).toEqual({ status: "ok", portfolioId: real.id });
    expect((await written()).map((fill) => fill.costsCentavos)).toEqual([0]);
  });

  it("Executei refuses a trade the proposal did not contain", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("execute-foreign-trade");
    currentUser = owner;
    const real = await realPortfolio(getDb(), owner);
    const [, second] = market.sessions;
    if (!second) throw new Error("test setup: sessions missing");
    await new RebalanceProposalsRepository(getDb(), owner).record(real, {
      session: second,
      trigger: "calendar",
      proposal: await buyProposal(market.first),
    });
    const [row] = await proposalRows(real.id);
    if (!row) throw new Error("test setup: no proposal");
    afterCloseOf(second);

    expect(
      await executeRebalanceProposalAction({
        proposalId: row.id,
        session: second,
        fills: [
          { ticker: market.second, side: "sell", quantity: "1", price: "30,00", costs: "0,00" },
        ],
      }),
    ).toEqual({ status: "error", error: "invalid_input" });
    expect((await proposalRows(real.id))[0]?.status).toBe("open");
  });
});

describe("Executei on a trade already imported (#561)", () => {
  async function withImportedTrade(label: string) {
    const market = await seedTwoTickers();
    const owner = await signUp(label);
    currentUser = owner;
    const real = await realPortfolio(getDb(), owner);
    const [, second] = market.sessions;
    if (!second) throw new Error("test setup: sessions missing");
    await new RebalanceProposalsRepository(getDb(), owner).record(real, {
      session: second,
      trigger: "calendar",
      proposal: await buyProposal(market.first),
    });
    const [row] = await proposalRows(real.id);
    if (!row) throw new Error("test setup: no proposal");
    afterCloseOf(second);
    const repository = await realLedger(getDb(), owner);
    const { ids } = await repository.insertFills([
      importedFill({
        ticker: market.first,
        side: "buy",
        quantity: 50,
        price: "30",
        session: second,
      }),
    ]);
    const input = {
      proposalId: row.id,
      session: second,
      fills: [{ ticker: market.first, side: "buy", quantity: "50", price: "30,10", costs: "1,00" }],
    };
    const status = async () => (await proposalRows(real.id))[0]?.status;
    return { market, real, second, repository, storedId: ids[0] ?? "", input, status };
  }

  it("writes nothing until answered, then keeps one trade and resolves the proposal", async () => {
    const { real, repository, input, status } = await withImportedTrade("execute-repeat");

    const first = await executeRebalanceProposalAction(input);
    expect.soft(first.status).toBe("review");
    expect(await repository.listFills()).toHaveLength(1);
    if (first.status !== "review") return;
    expect(await status()).toBe("open");

    expect(
      await executeRebalanceProposalAction({
        ...input,
        repeats: { basis: first.basis, different: [] },
      }),
    ).toEqual({ status: "ok", portfolioId: real.id });
    expect(await repository.listFills()).toMatchObject([{ source: "manual", costsCentavos: 100 }]);
    expect(await status()).toBe("executed");
  });

  it("leaves a grouped imported fill alone and still resolves the proposal", async () => {
    const { market, second, repository, storedId, input, status } =
      await withImportedTrade("execute-grouped");
    await repository.group(null, [storedId], () => ({
      ok: true,
      state: {
        underlying: market.first,
        expiry: null,
        openedAt: second,
        status: "open",
        closedAt: null,
      },
    }));
    const before = await repository.listFills();

    const first = await executeRebalanceProposalAction(input);
    if (first.status !== "review") throw new Error(`expected a review, got ${first.status}`);
    expect(
      (
        await executeRebalanceProposalAction({
          ...input,
          repeats: { basis: first.basis, different: [] },
        })
      ).status,
    ).toBe("ok");
    expect(await repository.listFills()).toEqual(before);
    expect(await status()).toBe("executed");
  });
});

describe("stale proposals (docs/adr/0093 'Stale proposals')", () => {
  it("Aplicar refuses a proposal the ledger outran, and the next empty night supersedes it", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("stale-apply");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const [first, second, third] = market.sessions;
    if (!first || !second || !third) throw new Error("test setup: sessions missing");
    await paperFill(owner, paper.id, {
      ticker: market.first,
      side: "buy",
      quantity: 1000,
      session: first,
    });
    await saveRebalanceTargetAction({
      portfolioId: paper.id,
      form: form(market, {
        assets: [{ ticker: market.first, percent: "0" }],
        cashPercent: "100",
        calendar: "none",
        bandPercent: "5",
      }),
    });
    await evaluateRebalances(getDb(), second);
    const [row] = await proposalRows(paper.id);
    if (!row) throw new Error("test setup: no proposal");
    expect((row.proposal as RebalanceProposal).trades).toEqual([
      expect.objectContaining({ ticker: market.first, side: "sell", quantity: 1000 }),
    ]);
    await paperFill(owner, paper.id, {
      ticker: market.first,
      side: "sell",
      quantity: 1000,
      session: second,
    });
    afterCloseOf(second);

    expect(await applyRebalanceProposalAction({ proposalId: row.id })).toEqual({
      status: "error",
      error: "stale",
    });
    expect((await proposalRows(paper.id))[0]?.status).toBe("open");
    expect(await getDb().select().from(fills).where(eq(fills.portfolioId, paper.id))).toHaveLength(
      2,
    );

    expect((await evaluateRebalances(getDb(), third)).empty).toBe(1);
    expect((await proposalRows(paper.id)).map(({ status }) => status)).toEqual(["superseded"]);
    expect(await applyRebalanceProposalAction({ proposalId: row.id })).toEqual({
      status: "error",
      error: "not_found",
    });
  });

  it("Aplicar accepts typed prices above the proposal's mark while the ledger is unchanged", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("stale-uptick");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");
    await evaluateRebalances(getDb(), first);
    const [row] = await proposalRows(paper.id);
    if (!row) throw new Error("test setup: no proposal");
    afterCloseOf(first);

    expect(
      await applyRebalanceProposalAction({
        proposalId: row.id,
        prices: { [market.first]: "31,00", [market.second]: "31,00" },
      }),
    ).toEqual({ status: "ok", portfolioId: paper.id });
    const written = await getDb().select().from(fills).where(eq(fills.portfolioId, paper.id));
    expect(written.map(({ price }) => price)).toEqual(["31.000000", "31.000000"]);
    expect((await proposalRows(paper.id))[0]?.status).toBe("applied");
  });

  it("Aplicar refuses a proposal whose cash a manual buy used up", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("stale-cash");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");
    await evaluateRebalances(getDb(), first);
    const [row] = await proposalRows(paper.id);
    if (!row) throw new Error("test setup: no proposal");
    await paperFill(owner, paper.id, {
      ticker: market.first,
      side: "buy",
      quantity: 3334,
      session: first,
    });
    afterCloseOf(first);

    expect(await applyRebalanceProposalAction({ proposalId: row.id })).toEqual({
      status: "error",
      error: "stale",
    });
    expect((await proposalRows(paper.id))[0]?.status).toBe("open");
  });

  it("saving or removing a target supersedes the portfolio's open proposals", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("stale-target");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    const [first, second] = market.sessions;
    if (!first || !second) throw new Error("test setup: sessions missing");
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    await evaluateRebalances(getDb(), first);
    expect((await proposalRows(paper.id)).map(({ status }) => status)).toEqual(["open"]);

    expect(await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) })).toEqual({
      status: "ok",
    });
    expect((await proposalRows(paper.id)).map(({ status }) => status)).toEqual(["superseded"]);

    await new RebalanceProposalsRepository(getDb(), owner).record(paper, {
      session: second,
      trigger: "band",
      proposal: await buyProposal(market.first),
    });
    expect(await removeRebalanceTargetAction(paper.id)).toEqual({ status: "ok" });
    expect((await proposalRows(paper.id)).map(({ status }) => status)).toEqual([
      "superseded",
      "superseded",
    ]);
  });

  it("re-running an older session adds no open proposal beside a newer one", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("stale-older");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({
      portfolioId: paper.id,
      form: form(market, { calendar: "none", bandPercent: "5" }),
    });
    const [, second, third] = market.sessions;
    if (!second || !third) throw new Error("test setup: sessions missing");

    await evaluateRebalances(getDb(), third);
    expect((await evaluateRebalances(getDb(), second)).proposalsWritten).toBe(0);

    expect(
      (await proposalRows(paper.id)).map(({ session, status }) => ({ session, status })),
    ).toEqual([{ session: third, status: "open" }]);
  });
});

describe("the actions' edges (docs/adr/0093 'LGPD')", () => {
  it("Calcular agora logs a portfolio read, and nothing for another user's portfolio", async () => {
    const market = await seedTwoTickers();
    const owner = await signUp("preview-access");
    const other = await signUp("preview-access-other");
    currentUser = owner;
    const paper = await paperPortfolio(getDb(), owner);
    await saveRebalanceTargetAction({ portfolioId: paper.id, form: form(market) });
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");
    afterCloseOf(first);
    const reads = (userId: string) =>
      getDb()
        .select({ id: accessLog.id })
        .from(accessLog)
        .where(and(eq(accessLog.userId, userId), eq(accessLog.event, "portfolio_read")));

    expect(await previewRebalanceAction({ portfolioId: paper.id, contribution: "" })).toMatchObject(
      { status: "ok" },
    );
    expect(await reads(owner.id)).toHaveLength(1);

    currentUser = other;
    expect(await previewRebalanceAction({ portfolioId: paper.id, contribution: "" })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await reads(other.id)).toHaveLength(0);
  });

  it("Aplicar refuses typed prices keyed by anything but a ticker, or for too many tickers", async () => {
    const owner = await signUp("apply-prices");
    currentUser = owner;
    const proposalId = crypto.randomUUID();
    expect(
      await applyRebalanceProposalAction({ proposalId, prices: { "not a ticker": "30,00" } }),
    ).toEqual({ status: "error", error: "invalid_input" });
    const tooMany = Object.fromEntries(
      Array.from({ length: 201 }, (_, index) => [`TICK${String(index).padStart(3, "0")}`, "1"]),
    );
    expect(await applyRebalanceProposalAction({ proposalId, prices: tooMany })).toEqual({
      status: "error",
      error: "invalid_input",
    });
    expect(await applyRebalanceProposalAction({ proposalId, prices: { PETR4: "30,00" } })).toEqual({
      status: "error",
      error: "not_found",
    });
  });
});

describe("tenant isolation (CLAUDE.md principle 5)", () => {
  it("user B cannot read, change, preview or resolve user A's target and proposals", async () => {
    const market = await seedTwoTickers();
    const userA = await signUp("isolation-a");
    const userB = await signUp("isolation-b");
    currentUser = userA;
    const paperA = await paperPortfolio(getDb(), userA);
    const realA = await realPortfolio(getDb(), userA);
    await saveRebalanceTargetAction({ portfolioId: paperA.id, form: form(market) });
    const [first, second] = market.sessions;
    if (!first || !second) throw new Error("test setup: sessions missing");
    await evaluateRebalances(getDb(), first);
    await new RebalanceProposalsRepository(getDb(), userA).record(realA, {
      session: second,
      trigger: "calendar",
      proposal: await buyProposal(market.first),
    });
    const [paperProposal] = await proposalRows(paperA.id);
    const [realProposal] = await proposalRows(realA.id);
    if (!paperProposal || !realProposal) throw new Error("test setup: no proposals");
    afterCloseOf(second);

    currentUser = userB;
    expect(await getMyRebalanceTarget(paperA.id)).toBeNull();
    expect(await getMyRebalanceInbox()).toEqual([]);
    expect(await saveRebalanceTargetAction({ portfolioId: paperA.id, form: form(market) })).toEqual(
      { status: "error", error: "not_found" },
    );
    expect(await removeRebalanceTargetAction(paperA.id)).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await previewRebalanceAction({ portfolioId: paperA.id, contribution: "" })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await applyRebalanceProposalAction({ proposalId: paperProposal.id })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(
      await executeRebalanceProposalAction({
        proposalId: realProposal.id,
        session: second,
        fills: [
          { ticker: market.first, side: "buy", quantity: "1", price: "30,00", costs: "0,00" },
        ],
      }),
    ).toEqual({ status: "error", error: "not_found" });
    expect(await ignoreRebalanceProposalAction(paperProposal.id)).toEqual({
      status: "error",
      error: "not_found",
    });

    const forged = { ...paperA };
    expect(await new RebalanceTargetsRepository(getDb(), userB).forPortfolio(forged)).toBeNull();
    expect(await new RebalanceProposalsRepository(getDb(), userB).history(forged)).toEqual([]);
    expect(await new RebalanceTargetsRepository(getDb(), userB).remove(forged)).toBe(false);

    expect((await proposalRows(paperA.id)).map(({ status }) => status)).toEqual(["open"]);
    expect((await proposalRows(realA.id)).map(({ status }) => status)).toEqual(["open"]);
    expect(await getDb().select().from(fills).where(eq(fills.userId, userA.id))).toEqual([]);
    expect(
      await new RebalanceTargetsRepository(getDb(), userA).forPortfolio(paperA),
    ).not.toBeNull();
  });

  it("a forged portfolio ref cannot write a target or a proposal into another user's portfolio", async () => {
    const market = await seedTwoTickers();
    const userA = await signUp("forged-a");
    const userB = await signUp("forged-b");
    const paperA = await paperPortfolio(getDb(), userA);
    const [first] = market.sessions;
    if (!first) throw new Error("test setup: sessions missing");
    const forged = { ...paperA };
    const target = rebalanceTargetSchema.parse({
      assets: [{ ticker: market.first, weight: "1.000000" }],
      cashWeight: "0.000000",
      policy: {
        calendar: "annual",
        band: null,
        minimumTrade: 0,
        mode: "sell_and_buy",
        lots: "round_lot_and_fractional",
      },
    });
    await expect(
      new RebalanceTargetsRepository(getDb(), userB).save(forged, target),
    ).rejects.toThrow();
    await expect(
      new RebalanceProposalsRepository(getDb(), userB).record(forged, {
        session: first,
        trigger: "calendar",
        proposal: await buyProposal(market.first),
      }),
    ).rejects.toThrow();
    expect(await proposalRows(paperA.id)).toEqual([]);
  });
});
