import { companyFundamentalsSchema } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { isProductionDeployment, readE2ESecret } from "@/modules/auth";
import { latestCandle } from "@/modules/market-data";

import { replaceCompanyFundamentals, type CompanyFundamentalsRow } from "./snapshot-repository";

export type SeedE2EFundamentalsResult =
  | { ok: true; session: string }
  | { ok: false; reason: "e2e_not_available" | "no_market_data" | "newer_snapshot_stored" };

interface Fixture {
  cnpj: string;
  companyName: string;
  tickers: string[];
  reading: Record<string, unknown>;
}

// Earnings yield ranks FTHA3, PETR4, FTHB3 and return on capital PETR4, FTHB3, FTHA3, so each
// of the three orders puts a different company first or second (docs/adr/0087). Each fixture's
// ebit, enterpriseValue and capitalEmployed reconcile exactly with its stated ratios
// (ebit / enterpriseValue = earningsYield, ebit / capitalEmployed = returnOnCapital,
// enterpriseValue / ebit = evToEbit), pinned by e2e-seed.test.ts.
function fixtures(ticker: string): Fixture[] {
  return [
    {
      cnpj: "33000167000101",
      companyName: "PETROLEO BRASILEIRO S.A. PETROBRAS",
      tickers: [ticker],
      reading: {
        ticker,
        ebit: 9_900_000_000_000,
        enterpriseValue: 55_000_000_000_000,
        capitalEmployed: 45_000_000_000_000,
        earningsYield: "0.18",
        returnOnCapital: "0.22",
        evToEbit: "5.555556",
        averageDailyTradedValue: 150_000_000_000,
      },
    },
    {
      cnpj: "90000000000191",
      companyName: "FETHA INDUSTRIA E2E S.A.",
      tickers: ["FTHA3"],
      reading: {
        ticker: "FTHA3",
        ebit: 1_000_000_000_000,
        enterpriseValue: 4_000_000_000_000,
        capitalEmployed: 10_000_000_000_000,
        earningsYield: "0.25",
        returnOnCapital: "0.1",
        evToEbit: "4",
        flags: ["share_count_unconfirmed"],
      },
    },
    {
      cnpj: "90000000000272",
      companyName: "FETHA SERVICOS E2E S.A.",
      tickers: ["FTHB3"],
      reading: {
        ticker: "FTHB3",
        ebit: 300_000_000_000,
        enterpriseValue: 2_500_000_000_000,
        capitalEmployed: 2_000_000_000_000,
        earningsYield: "0.12",
        returnOnCapital: "0.15",
        evToEbit: "8.333333",
      },
    },
    {
      cnpj: "90000000000353",
      companyName: "BANCO FETHA E2E S.A.",
      tickers: ["FTHC4"],
      reading: { ticker: "FTHC4", sector: "financial", status: "financial" },
    },
  ];
}

function row(session: string, fixture: Fixture): CompanyFundamentalsRow {
  const reading = companyFundamentalsSchema.parse({
    company: fixture.cnpj,
    sector: "other",
    status: "computed",
    statement: {
      form: "quarterly",
      periodEnd: "2026-09-30",
      version: 1,
      basis: "consolidated",
      asOf: "2026-11-13T03:00:00.000Z",
    },
    ebit: 9_000_000_000_000,
    marketCap: 40_000_000_000_000,
    enterpriseValue: 50_000_000_000_000,
    capitalEmployed: 41_000_000_000_000,
    earningsYield: null,
    returnOnCapital: null,
    evToEbit: null,
    averageDailyTradedValue: 2_000_000_000,
    flags: [],
    ...fixture.reading,
  });
  return {
    cnpj: fixture.cnpj,
    session,
    companyName: fixture.companyName,
    tickers: fixture.tickers,
    reading,
    documentUrl:
      "https://www.rad.cvm.gov.br/ENET/frmExibirArquivoIPEExterno.aspx?NumeroProtocoloEntrega=1",
  };
}

export function e2eFundamentalsRows(session: string, ticker: string): CompanyFundamentalsRow[] {
  return fixtures(ticker).map((fixture) => row(session, fixture));
}

// E2E only (the CI database holds no CVM statements): replaces the fundamentals snapshot with
// three ranked companies, the first on `ticker` at its newest ingested close, and one bank.
export async function seedE2EFundamentals(
  db: Database,
  ticker: string,
): Promise<SeedE2EFundamentalsResult> {
  if (isProductionDeployment() || !readE2ESecret()) {
    return { ok: false, reason: "e2e_not_available" };
  }
  const candle = await latestCandle(db, ticker);
  if (!candle) return { ok: false, reason: "no_market_data" };
  const written = await replaceCompanyFundamentals(
    db,
    candle.session,
    e2eFundamentalsRows(candle.session, ticker),
  );
  if (written === "superseded") return { ok: false, reason: "newer_snapshot_stored" };
  return { ok: true, session: candle.session };
}
