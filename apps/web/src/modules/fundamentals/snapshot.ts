import { instantSchema } from "@fetha/contracts";
import { engine, engineErrorCodes, type CompanyFundamentals } from "@fetha/engine";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";
import {
  allCompanySectors,
  allCompanyTickers,
  allListedShares,
  buildCompanyFundamentalsView,
  companyStatementsForSnapshot,
  tradingSessionForDate,
  type CompanyStatement,
} from "@/modules/market-data";

import { companyUniverse, engineStatement } from "./snapshot-input";
import { replaceCompanyFundamentals, type CompanyFundamentalsRow } from "./snapshot-repository";

export const fundamentalsSnapshotErrors = [
  ...engineErrorCodes,
  "missing_session",
  "unexpected",
] as const;
export type FundamentalsSnapshotError = (typeof fundamentalsSnapshotErrors)[number];

export interface FundamentalsSnapshotOutcome {
  session: string;
  // `deadline`: the run had no time left to start; the stored snapshot is untouched, as on `failed`.
  status: "ok" | "deadline" | "failed";
  companies: number;
  computed: number;
  error: FundamentalsSnapshotError | null;
}

export interface FundamentalsSnapshotInput {
  session: string;
  deadlineAt?: number;
  now?: () => number;
}

function outcome(
  session: string,
  fields: Partial<FundamentalsSnapshotOutcome>,
): FundamentalsSnapshotOutcome {
  return { session, status: "ok", companies: 0, computed: 0, error: null, ...fields };
}

function newerStatement(a: CompanyStatement, b: CompanyStatement): CompanyStatement {
  const order =
    a.deliveredOn.localeCompare(b.deliveredOn) ||
    a.periodEnd.localeCompare(b.periodEnd) ||
    a.form.localeCompare(b.form) ||
    a.version - b.version;
  return order < 0 ? b : a;
}

function statementKey(cnpj: string, form: string, periodEnd: string, version: number): string {
  return `${cnpj}|${form}|${periodEnd}|${String(version)}`;
}

function snapshotRows(
  readings: readonly CompanyFundamentals[],
  session: string,
  tickersOf: ReadonlyMap<string, string[]>,
  statements: readonly CompanyStatement[],
): CompanyFundamentalsRow[] {
  const newest = new Map<string, CompanyStatement>();
  const byKey = new Map<string, CompanyStatement>();
  for (const statement of statements) {
    const current = newest.get(statement.cnpj);
    newest.set(statement.cnpj, current ? newerStatement(current, statement) : statement);
    byKey.set(
      statementKey(statement.cnpj, statement.form, statement.periodEnd, statement.version),
      statement,
    );
  }
  return readings.map((reading) => {
    const used = reading.statement
      ? byKey.get(
          statementKey(
            reading.company,
            reading.statement.form === "quarterly" ? "itr" : "dfp",
            reading.statement.periodEnd,
            reading.statement.version,
          ),
        )
      : undefined;
    return {
      cnpj: reading.company,
      session,
      companyName: newest.get(reading.company)?.companyName ?? null,
      tickers: tickersOf.get(reading.company) ?? [],
      reading,
      documentUrl: used?.documentUrl ?? null,
    };
  });
}

// The nightly fundamentals step (docs/adr/0087): every company's reading at `session`'s close,
// replacing the stored snapshot whole, or leaving it untouched when anything fails.
export async function computeFundamentalsSnapshot(
  db: Database,
  input: FundamentalsSnapshotInput,
): Promise<FundamentalsSnapshotOutcome> {
  const { session } = input;
  const now = input.now ?? Date.now;
  if (input.deadlineAt !== undefined && now() >= input.deadlineAt) {
    return outcome(session, { status: "deadline" });
  }

  try {
    const trading = await tradingSessionForDate(db, session);
    if (!trading) {
      return outcome(session, { status: "failed", error: "missing_session" });
    }
    const [companyTickers, sectors, listedShares, stored] = await Promise.all([
      allCompanyTickers(db),
      allCompanySectors(db),
      allListedShares(db),
      companyStatementsForSnapshot(db, session),
    ]);
    const universe = companyUniverse({ companyTickers, sectors, listedShares });
    const tickersOf = new Map(
      universe.companies.map((c) => [c.company, c.tickers.map((t) => t.ticker)]),
    );
    const statements = stored.filter((statement) => tickersOf.has(statement.cnpj));
    const at = instantSchema.parse(trading.close);
    const view = await buildCompanyFundamentalsView(
      db,
      [...tickersOf.values()].flat(),
      new Date(at),
    );

    const result = await engine.companyFundamentals({
      view,
      companies: universe.companies,
      statements: statements.map(engineStatement),
      shareCounts: universe.shareCounts,
      at,
    });
    if (!result.ok) {
      console.error("fundamentals snapshot refused by the engine", result.error);
      return outcome(session, { status: "failed", error: result.error.code });
    }

    const { companies } = result.value;
    await replaceCompanyFundamentals(
      db,
      snapshotRows(companies, result.value.session, tickersOf, statements),
    );
    return outcome(session, {
      companies: companies.length,
      computed: companies.filter((company) => company.status === "computed").length,
    });
  } catch (error) {
    console.error("fundamentals snapshot failed", safeDbErrorMessage(error));
    return outcome(session, { status: "failed", error: "unexpected" });
  }
}
