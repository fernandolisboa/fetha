import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { defaultRankingSettings } from "./ranking-settings";
import { loadFundamentalsRanking, loadTickerFundamentals } from "./queries";
import { companyFundamentals } from "./schema";

const SESSION = "2031-03-14";

function reading(company: string, ticker: string | null, overrides: Record<string, unknown> = {}) {
  return {
    company,
    sector: "other",
    status: "computed",
    ticker,
    statement: {
      form: "annual",
      periodEnd: "2030-12-31",
      version: 1,
      basis: "consolidated",
      asOf: "2031-03-14T03:00:00.000Z",
    },
    ebit: 180_000_000,
    marketCap: 1_000_000_000,
    enterpriseValue: 1_400_000_000,
    capitalEmployed: 1_050_000_000,
    earningsYield: "0.128571",
    returnOnCapital: "0.171429",
    evToEbit: "7.777778",
    averageDailyTradedValue: 500_000_000,
    flags: [],
    ...overrides,
  };
}

async function seed(): Promise<void> {
  await getDb()
    .insert(companyFundamentals)
    .values([
      {
        cnpj: "11111111000111",
        session: SESSION,
        companyName: "ACME S.A.",
        tickers: ["ZQAC3", "ZQAC4"],
        reading: reading("11111111000111", "ZQAC4", {
          earningsYield: "0.2",
          returnOnCapital: "0.1",
        }),
        documentUrl: "https://www.rad.cvm.gov.br/ENET/doc?NumeroProtocoloEntrega=1",
      },
      {
        cnpj: "22222222000122",
        session: SESSION,
        companyName: "BETA S.A.",
        tickers: ["ZQBB3"],
        reading: reading("22222222000122", "ZQBB3", {
          earningsYield: "0.1",
          returnOnCapital: "0.3",
          averageDailyTradedValue: 200_000_000,
        }),
        documentUrl: null,
      },
      {
        cnpj: "33333333000133",
        session: SESSION,
        companyName: "BANCO GAMA S.A.",
        tickers: ["ZQGM3"],
        reading: reading("33333333000133", "ZQGM3", { sector: "financial", status: "financial" }),
        documentUrl: null,
      },
      {
        cnpj: "44444444000144",
        session: SESSION,
        companyName: "QUEBRADA S.A.",
        tickers: ["ZQQB3"],
        reading: { company: "44444444000144", status: "from a future engine" },
        documentUrl: null,
      },
    ]);
}

beforeEach(async () => {
  await getDb().delete(companyFundamentals);
});
afterEach(async () => {
  await getDb().delete(companyFundamentals);
});

describe("loadFundamentalsRanking", () => {
  it("is empty before the first snapshot", async () => {
    expect(await loadFundamentalsRanking(getDb(), defaultRankingSettings)).toEqual({
      status: "empty",
    });
  });

  it("ranks the snapshot's readable rows and lists the rest with their reason", async () => {
    await seed();

    const result = await loadFundamentalsRanking(getDb(), defaultRankingSettings);
    if (result.status !== "ok") throw new Error("the seed must rank");

    expect(result.view.session).toBe(SESSION);
    expect(result.view.ranked.map((row) => [row.position, row.ticker, row.companyName])).toEqual([
      [1, "ZQAC4", "ACME S.A."],
      [2, "ZQBB3", "BETA S.A."],
    ]);
    expect(result.view.excluded).toEqual([
      {
        reason: "financial",
        companies: [{ company: "33333333000133", ticker: "ZQGM3", companyName: "BANCO GAMA S.A." }],
      },
    ]);
  });

  it("applies the order and the liquidity floor, in reais per day", async () => {
    await seed();

    const result = await loadFundamentalsRanking(getDb(), {
      ...defaultRankingSettings,
      order: "qualidade",
      liquidity: "3000000",
    });
    if (result.status !== "ok") throw new Error("the seed must rank");

    expect(result.view.ranked.map((row) => row.ticker)).toEqual(["ZQAC4"]);
    expect(result.view.excluded.map((group) => group.reason)).toEqual([
      "financial",
      "below_liquidity",
    ]);

    const quality = await loadFundamentalsRanking(getDb(), {
      ...defaultRankingSettings,
      order: "qualidade",
    });
    if (quality.status !== "ok") throw new Error("the seed must rank");
    expect(quality.view.ranked.map((row) => [row.position, row.ticker])).toEqual([
      [1, "ZQBB3"],
      [2, "ZQAC4"],
    ]);
  });

  it("is unreadable when a snapshot exists but no row parses", async () => {
    await getDb()
      .insert(companyFundamentals)
      .values([
        {
          cnpj: "55555555000155",
          session: SESSION,
          companyName: "QUEBRADA S.A.",
          tickers: ["ZQQB3"],
          reading: { company: "55555555000155", status: "from a future engine" },
          documentUrl: null,
        },
      ]);

    expect(await loadFundamentalsRanking(getDb(), defaultRankingSettings)).toEqual({
      status: "unreadable",
    });
  });
});

describe("loadTickerFundamentals", () => {
  it("reads the row listing the ticker, whichever of its tickers it is", async () => {
    await seed();

    const acme = await loadTickerFundamentals(getDb(), "ZQAC3");

    expect(acme).toMatchObject({
      session: SESSION,
      companyName: "ACME S.A.",
      documentUrl: "https://www.rad.cvm.gov.br/ENET/doc?NumeroProtocoloEntrega=1",
      reading: { ticker: "ZQAC4", earningsYield: "0.2" },
    });
  });

  it("is null for a ticker no row lists and for a row that no longer parses", async () => {
    await seed();

    expect(await loadTickerFundamentals(getDb(), "ZQZZ3")).toBeNull();
    expect(await loadTickerFundamentals(getDb(), "ZQQB3")).toBeNull();
  });
});
