import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import type { ParsedCashDistribution } from "../adapters/proventos/parser";
import { cashDistributionIssuers, cashDistributions } from "../schema";
import {
  distributionsForTickers,
  issuersDueForFetch,
  markIssuerFetched,
  trackIssuers,
  upsertCashDistributions,
} from "./cash-distribution-repository";

const ISIN = "BRPETRACNPR6";

function row(overrides: Partial<ParsedCashDistribution> = {}): ParsedCashDistribution {
  return {
    ticker: "PETR4",
    isin: ISIN,
    kind: "dividend",
    amountPerShare: "0.47156696000",
    lastComSession: "2026-08-21",
    paymentDate: null,
    approvedOn: "2026-08-06",
    ...overrides,
  };
}

afterEach(async () => {
  const db = getDb();
  await db.delete(cashDistributions).where(eq(cashDistributions.isin, ISIN));
  await db
    .delete(cashDistributionIssuers)
    .where(inArray(cashDistributionIssuers.issuer, ["PETR", "ITUB", "VALE"]));
});

describe("upsertCashDistributions", () => {
  it("writes a row and re-ingesting the same window inserts nothing", async () => {
    const db = getDb();
    expect(await upsertCashDistributions(db, [row()])).toBe(1);
    expect(await upsertCashDistributions(db, [row()])).toBe(0);

    const stored = await distributionsForTickers(db, ["PETR4"]);
    expect(stored).toEqual([
      {
        ticker: "PETR4",
        kind: "dividend",
        amountPerShare: "0.471566960000",
        lastComSession: "2026-08-21",
        paymentDate: null,
      },
    ]);
  });

  it("replaces the stale undated row once the dated one appears, in the same transaction", async () => {
    const db = getDb();
    await upsertCashDistributions(db, [row({ paymentDate: null })]);
    expect(await distributionsForTickers(db, ["PETR4"])).toHaveLength(1);

    const written = await upsertCashDistributions(db, [row({ paymentDate: "2026-12-21" })]);
    expect(written).toBe(1);

    const stored = await distributionsForTickers(db, ["PETR4"]);
    expect(stored).toEqual([
      {
        ticker: "PETR4",
        kind: "dividend",
        amountPerShare: "0.471566960000",
        lastComSession: "2026-08-21",
        paymentDate: "2026-12-21",
      },
    ]);
  });

  it("keeps a dated row and a later identical dated announcement as one, not duplicated", async () => {
    const db = getDb();
    await upsertCashDistributions(db, [row({ paymentDate: "2026-12-21" })]);
    const written = await upsertCashDistributions(db, [row({ paymentDate: "2026-12-21" })]);
    expect(written).toBe(0);
    expect(await distributionsForTickers(db, ["PETR4"])).toHaveLength(1);
  });

  it("is a no-op on an empty batch", async () => {
    expect(await upsertCashDistributions(getDb(), [])).toBe(0);
  });

  it("replaces a restated amount for the same announcement instead of duplicating it", async () => {
    const db = getDb();
    await upsertCashDistributions(db, [row({ paymentDate: "2026-12-21" })]);
    const written = await upsertCashDistributions(db, [
      row({ paymentDate: "2026-12-21", amountPerShare: "0.50000000000" }),
    ]);
    expect(written).toBe(1);

    const stored = await distributionsForTickers(db, ["PETR4"]);
    expect(stored).toEqual([
      {
        ticker: "PETR4",
        kind: "dividend",
        amountPerShare: "0.500000000000",
        lastComSession: "2026-08-21",
        paymentDate: "2026-12-21",
      },
    ]);
  });

  it("treats a different approvedOn as a distinct announcement, not a restatement", async () => {
    const db = getDb();
    await upsertCashDistributions(db, [row({ paymentDate: "2026-12-21" })]);
    const written = await upsertCashDistributions(db, [
      row({ paymentDate: "2026-12-21", approvedOn: "2026-09-01" }),
    ]);
    expect(written).toBe(1);
    expect(await distributionsForTickers(db, ["PETR4"])).toHaveLength(2);
  });
});

describe("issuer tracking", () => {
  it("tracks new issuers unfetched and rotates oldest-fetched first", async () => {
    const db = getDb();
    const since = new Date("2026-12-29T00:00:00Z");
    await trackIssuers(db, ["PETR", "ITUB"]);

    const due = await issuersDueForFetch(db, ["PETR", "ITUB"], since);
    expect(due.issuers).toContain("PETR");
    expect(due.issuers).toContain("ITUB");
    expect(due.more).toBe(false);

    await markIssuerFetched(db, "PETR", new Date("2026-01-01T00:00:00Z"));
    await markIssuerFetched(db, "ITUB", new Date("2026-06-01T00:00:00Z"));

    expect((await issuersDueForFetch(db, ["PETR", "ITUB"], since)).issuers).toEqual([
      "PETR",
      "ITUB",
    ]);
  });

  it("leaves out an issuer already fetched since the given instant", async () => {
    const db = getDb();
    const since = new Date("2026-12-29T00:00:00Z");
    await trackIssuers(db, ["PETR", "ITUB"]);
    await markIssuerFetched(db, "PETR", since);
    await markIssuerFetched(db, "ITUB", new Date("2026-12-28T23:59:59Z"));

    expect((await issuersDueForFetch(db, ["PETR", "ITUB"], since)).issuers).toEqual(["ITUB"]);
  });

  it("does not overwrite an already-tracked issuer", async () => {
    const db = getDb();
    await trackIssuers(db, ["VALE"]);
    await markIssuerFetched(db, "VALE", new Date("2026-01-01T00:00:00Z"));
    await trackIssuers(db, ["VALE"]);

    const [stored] = await db
      .select()
      .from(cashDistributionIssuers)
      .where(eq(cashDistributionIssuers.issuer, "VALE"));
    expect(stored?.lastFetchedAt).not.toBeNull();
  });
});
