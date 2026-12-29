import { eq, inArray, like } from "drizzle-orm";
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
  await db.delete(cashDistributionIssuers).where(like(cashDistributionIssuers.issuer, "Z%"));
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

  it("throws when every issuer attempted fails, and never advances last_fetched_at for it", async () => {
    const db = getDb();
    const failingFetch: typeof fetch = () => Promise.reject(new TypeError("network down"));

    await expect(runProventos(db, ["PETR4"], failingFetch)).rejects.toThrow(
      /failed for every issuer/,
    );

    const [issuer] = await db
      .select()
      .from(cashDistributionIssuers)
      .where(eq(cashDistributionIssuers.issuer, "PETR"));
    expect(issuer?.lastFetchedAt).toBeNull();
  });

  it("reports a partial failure as skipped rows without throwing", async () => {
    const db = getDb();
    const mixedFetch: typeof fetch = (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const encoded = url.split("/").pop() ?? "";
      const issuer = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as {
        issuingCompany: string;
      };
      if (issuer.issuingCompany === "HGLG") {
        return Promise.reject(new TypeError("network down"));
      }
      return Promise.resolve(
        new Response(JSON.stringify([{ code: "PETR", cashDividends: [] }]), { status: 200 }),
      );
    };

    const result = await runProventos(db, ["PETR4", "HGLG11"], mixedFetch);
    expect(result.rowCount).toBe(0);
    expect(result.skippedRows).toBe(1);
    expect(result.pending).toBe(true);

    const rows = await db
      .select()
      .from(cashDistributionIssuers)
      .where(inArray(cashDistributionIssuers.issuer, ["PETR", "HGLG"]));
    const petr = rows.find((row) => row.issuer === "PETR");
    const hglg = rows.find((row) => row.issuer === "HGLG");
    expect(petr?.lastFetchedAt).not.toBeNull();
    expect(hglg?.lastFetchedAt).toBeNull();
  });

  it("stops the issuer loop at the deadline, leaving the rest untouched for next night", async () => {
    const db = getDb();
    const neverResolvingFetch: typeof fetch = () => new Promise(() => undefined);

    const result = await runProventos(db, ["PETR4", "HGLG11"], neverResolvingFetch, Date.now() - 1);
    expect(result).toEqual({ rowCount: 0, skippedRows: 0, pending: true });

    const rows = await db
      .select()
      .from(cashDistributionIssuers)
      .where(inArray(cashDistributionIssuers.issuer, ["PETR", "HGLG"]));
    expect(rows.every((row) => row.lastFetchedAt === null)).toBe(true);
  });

  // Records the issuer of every request; the ones in `failing` are refused.
  function issuerFetch(asked: string[], failing: readonly string[] = []): typeof fetch {
    return (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const { issuingCompany } = JSON.parse(
        Buffer.from(url.split("/").pop() ?? "", "base64").toString("utf8"),
      ) as { issuingCompany: string };
      asked.push(issuingCompany);
      return Promise.resolve(
        failing.includes(issuingCompany)
          ? new Response("bad request", { status: 400 })
          : new Response(JSON.stringify([]), { status: 200 }),
      );
    };
  }

  it("asks only for the missing issuer later the same day, and for all of them the next", async () => {
    const db = getDb();
    const tickers = ["PETR4", "HGLG11"];
    const morning = new Date("2026-12-29T01:00:00.000Z");
    const evening = new Date("2026-12-29T23:00:00.000Z");
    const nextDay = new Date("2026-12-30T01:00:00.000Z");

    const first = await runProventos(db, tickers, issuerFetch([], ["HGLG"]), Infinity, morning);
    expect(first.pending).toBe(true);

    const stillFailing = await runProventos(
      db,
      tickers,
      issuerFetch([], ["HGLG"]),
      Infinity,
      evening,
    );
    expect(stillFailing).toEqual({ rowCount: 0, skippedRows: 1, pending: true });

    const second: string[] = [];
    const completed = await runProventos(db, tickers, issuerFetch(second), Infinity, evening);
    expect(second).toEqual(["HGLG"]);
    expect(completed).toEqual({ rowCount: 0, skippedRows: 0 });

    const third: string[] = [];
    await runProventos(db, tickers, issuerFetch(third), Infinity, nextDay);
    expect(third.sort()).toEqual(["HGLG", "PETR"]);
  });

  it("stays pending over a universe larger than one batch until a later run takes the rest", async () => {
    const db = getDb();
    const tickers = Array.from({ length: 81 }, (_, index) => `Z${String(index).padStart(3, "0")}3`);
    const now = new Date("2026-12-29T01:00:00.000Z");

    const first: string[] = [];
    const firstResult = await runProventos(db, tickers, issuerFetch(first), Infinity, now);
    expect(first).toHaveLength(80);
    expect(firstResult.pending).toBe(true);

    const second: string[] = [];
    const secondResult = await runProventos(db, tickers, issuerFetch(second), Infinity, now);
    expect(second).toHaveLength(1);
    expect(first).not.toContain(second[0]);
    expect(secondResult.pending).toBeUndefined();
  });

  it("prunes an issuer no longer in the universe, never wiping all issuers on an empty universe", async () => {
    const db = getDb();
    await db.insert(cashDistributionIssuers).values([{ issuer: "PETR" }, { issuer: "HGLG" }]);

    await runProventos(db, ["PETR4"], () =>
      Promise.resolve(new Response(JSON.stringify([]), { status: 200 })),
    );

    const rows = await db
      .select()
      .from(cashDistributionIssuers)
      .where(inArray(cashDistributionIssuers.issuer, ["PETR", "HGLG"]));
    expect(rows.map((row) => row.issuer)).toEqual(["PETR"]);
  });
});
