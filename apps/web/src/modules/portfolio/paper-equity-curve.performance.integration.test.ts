import { afterEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import {
  clockAfterCloseOf,
  seedBackdatedMarket,
  type BackdatedMarket,
} from "@/db/test/backdated-market";
import { paperPortfolio } from "@/db/test/portfolio";
import { user } from "@/modules/auth/schema";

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

const { simulateBackdatedAction } = await import("./paper-backdated-actions");
const { loadPaperEquityCurve } = await import("./paper-equity-curve-request");

const SESSIONS = 520;
const ENTRY = 10;
const LAST = 509;
// docs/adr/0091 "Performance budget".
const BUDGET_MS = 8000;

let market: BackdatedMarket | null = null;
let email: string | null = null;

afterEach(async () => {
  currentUser = null;
  if (email) await deleteTestUser(getDb(), email);
  await market?.cleanup();
  market = null;
  email = null;
});

const priceSeries = (base: number, amplitude: number) =>
  new Map(
    Array.from({ length: SESSIONS }, (_, index) => [
      index,
      (base + amplitude * Math.sin(index / 9)).toFixed(2),
    ]),
  );

describe("the paper equity curve's performance budget (docs/adr/0091)", () => {
  it("builds 500 sessions of a 4-leg option operation within the budget", async () => {
    const prefix = "WPRF";
    const legs = [
      {
        ticker: `${prefix}P250`,
        right: "put" as const,
        strike: "25",
        side: "buy" as const,
        base: 0.4,
        amplitude: 0.05,
      },
      {
        ticker: `${prefix}P280`,
        right: "put" as const,
        strike: "28",
        side: "sell" as const,
        base: 1.1,
        amplitude: -0.15,
      },
      {
        ticker: `${prefix}C320`,
        right: "call" as const,
        strike: "32",
        side: "sell" as const,
        base: 1.1,
        amplitude: 0.2,
      },
      {
        ticker: `${prefix}C350`,
        right: "call" as const,
        strike: "35",
        side: "buy" as const,
        base: 0.4,
        amplitude: 0.08,
      },
    ];
    market = await seedBackdatedMarket(getDb(), {
      start: "1990-01-02",
      closes: Array.from({ length: SESSIONS }, (_, index) => (30 + Math.sin(index / 9)).toFixed(2)),
      ibov: Array.from({ length: SESSIONS }, (_, index) => String(100000 + index * 10)),
      cdi: "0.1065",
      options: legs.map((leg) => ({
        ticker: leg.ticker,
        right: leg.right,
        strike: `${leg.strike}.00000000`,
        expiryIndex: SESSIONS - 2,
        closes: priceSeries(leg.base, leg.amplitude),
      })),
    });
    const sessionAt = (index: number) => market?.sessions[index] ?? "";
    clockAfterCloseOf(sessionAt(LAST));

    email = `fetha-curve-perf-${crypto.randomUUID()}@example.com`;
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
    const paper = await paperPortfolio(getDb(), row);
    expect(
      await simulateBackdatedAction({
        legs: legs.map((leg) => ({ ticker: leg.ticker, side: leg.side, quantity: 100 })),
        entrySession: sessionAt(ENTRY),
        target: { kind: "existing", portfolioId: paper.id },
      }),
    ).toMatchObject({ status: "ok" });

    const started = performance.now();
    const result = await loadPaperEquityCurve(getDb(), row, paper, new Date());
    const elapsed = performance.now() - started;
    console.info(
      `paper equity curve: ${String(LAST - ENTRY + 1)} sessions in ${elapsed.toFixed(0)} ms`,
    );

    if (!result.ok) throw new Error(`curve refused: ${JSON.stringify(result)}`);
    expect(result.curve.points).toHaveLength(LAST - ENTRY + 1);
    // Every leg marked at its close: the entry session's P&L is only costs and slippage, never
    // the R$ 140,00 net credit an unpriced leg would leave in cash.
    expect(Math.abs(result.curve.points[0]?.pnl ?? Infinity)).toBeLessThan(5_000);
    expect(new Set(result.curve.points.map((point) => point.equity)).size).toBeGreaterThan(1);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  }, 120_000);
});
