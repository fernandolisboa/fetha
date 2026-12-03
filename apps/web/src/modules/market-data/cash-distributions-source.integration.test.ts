import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { issuerUniverseOf, runProventos } from "./cash-distributions-source";
import { ibovespa } from "./market-index";
import { cashDistributionIssuers, cashDistributions, optionSeries } from "./schema";

const OPTION_ISIN = "BRPETRTEST01";

afterEach(async () => {
  const db = getDb();
  await db.delete(optionSeries).where(eq(optionSeries.isin, OPTION_ISIN));
  await db
    .delete(cashDistributionIssuers)
    .where(inArray(cashDistributionIssuers.issuer, ["PETR", "HGLG"]));
  await db
    .delete(cashDistributions)
    .where(inArray(cashDistributions.ticker, ["PETR4", "PETR3", "HGLG11"]));
});

describe("issuerUniverseOf", () => {
  it("excludes market indexes and option tickers, keeps stock/fund issuers", async () => {
    const db = getDb();
    await db.insert(optionSeries).values({
      isin: OPTION_ISIN,
      ticker: "PETRJ100",
      underlying: "PETR4",
      right: "call",
      strike: "10",
      expiry: "2026-12-18",
      style: "american",
      asOf: new Date(),
    });

    const universe = await issuerUniverseOf(db, ["PETR4", "PETRJ100", "HGLG11", ibovespa.ticker]);
    expect(universe).toEqual(["HGLG", "PETR"]);
  });

  it("is empty for an empty candidate list", async () => {
    expect(await issuerUniverseOf(getDb(), [])).toEqual([]);
  });
});

describe("runProventos", () => {
  it("fetches, parses and stores distributions for the issuer universe", async () => {
    const db = getDb();
    const fakeFetch: typeof fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify([
            {
              code: "PETR",
              cashDividends: [
                {
                  isinCode: "BRPETRACNPR6",
                  label: "DIVIDENDO",
                  rate: "0,47156696000",
                  lastDatePrior: "21/08/2026",
                  paymentDate: "21/12/2026",
                  approvedOn: "06/08/2026",
                },
              ],
            },
          ]),
          { status: 200 },
        ),
      );

    const result = await runProventos(db, ["PETR4"], fakeFetch);
    expect(result).toEqual({ rowCount: 1, skippedRows: 0 });

    const [issuer] = await db
      .select()
      .from(cashDistributionIssuers)
      .where(eq(cashDistributionIssuers.issuer, "PETR"));
    expect(issuer?.lastFetchedAt).not.toBeNull();
  });

  it("counts a failed issuer and still rotates it (no crash)", async () => {
    const db = getDb();
    const failingFetch: typeof fetch = () => Promise.reject(new TypeError("network down"));

    const result = await runProventos(db, ["PETR4"], failingFetch);
    expect(result.rowCount).toBe(0);
    expect(result.skippedRows).toBeGreaterThan(0);

    const [issuer] = await db
      .select()
      .from(cashDistributionIssuers)
      .where(eq(cashDistributionIssuers.issuer, "PETR"));
    expect(issuer?.lastFetchedAt).not.toBeNull();
  });
});
