import { eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { companyStatements } from "../schema";

import type { CompanyStatement } from "../adapters/cvm/schema";
import {
  companyStatementsForSnapshot,
  insertCompanyStatements,
} from "./company-statement-repository";

const COMPANY = "99999999000191";
const OTHER_COMPANY = "99999999000272";

const NEW_LINES_EMPTY = {
  equityMethodIncomeQuarter: null,
  equityMethodIncomeYearToDate: null,
  nonControllingInterest: null,
  longTermReceivables: null,
  longTermInventories: null,
  longTermBiologicalAssets: null,
  investmentProperty: null,
  intangibles: null,
  goodwill: null,
  filedOnCapital: null,
  filedPnCapital: null,
  filedOnTreasury: null,
  filedPnTreasury: null,
} satisfies Partial<CompanyStatement>;

const NEW_LINES = {
  equityMethodIncomeQuarter: "-12.5",
  equityMethodIncomeYearToDate: "40",
  nonControllingInterest: "7",
  longTermReceivables: "1",
  longTermInventories: "2",
  longTermBiologicalAssets: "3",
  investmentProperty: "4",
  intangibles: "5",
  goodwill: "6",
  filedOnCapital: "1000",
  filedPnCapital: "500",
  filedOnTreasury: "10",
  filedPnTreasury: "0",
} satisfies Partial<CompanyStatement>;

function statement(overrides: Partial<CompanyStatement> = {}): CompanyStatement {
  return {
    cnpj: COMPANY,
    form: "itr",
    periodEnd: "2026-06-30",
    version: 1,
    deliveredOn: "2026-08-10",
    companyName: "EXEMPLO S.A.",
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart: "2026-01-01",
    quarterStart: "2026-04-01",
    revenueQuarter: "100",
    ebitQuarter: "20",
    netIncomeQuarter: "10",
    revenueYearToDate: "200",
    ebitYearToDate: "40",
    netIncomeYearToDate: "20",
    totalAssets: "1000",
    currentAssets: "300",
    cash: "50",
    shortTermInvestments: "25",
    propertyPlantEquipment: "400",
    currentLiabilities: "150",
    shortTermDebt: "30",
    longTermDebt: "200",
    equity: "500",
    sharesOn: "990",
    sharesPn: "500",
    shareCountScale: "unit",
    documentUrl: null,
    ...NEW_LINES_EMPTY,
    ...overrides,
  };
}

async function stored(cnpj = COMPANY) {
  return getDb().select().from(companyStatements).where(eq(companyStatements.cnpj, cnpj));
}

async function cleanup(): Promise<void> {
  await getDb()
    .delete(companyStatements)
    .where(inArray(companyStatements.cnpj, [COMPANY, OTHER_COMPANY]));
}

beforeEach(cleanup);
afterEach(cleanup);

describe("insertCompanyStatements", () => {
  it("fills only the new lines of a stored version, once, and leaves every older figure alone", async () => {
    const db = getDb();
    expect(await insertCompanyStatements(db, [statement()])).toBe(1);

    const reread = statement({ ...NEW_LINES, ebitYearToDate: "999", sharesOn: "1" });
    expect(await insertCompanyStatements(db, [reread])).toBe(1);

    const [row] = await stored();
    expect(row).toMatchObject({ ...NEW_LINES, ebitYearToDate: "40", sharesOn: "990" });

    expect(await insertCompanyStatements(db, [reread])).toBe(0);
    const changed = statement({ ...NEW_LINES, goodwill: "600", filedOnCapital: "2" });
    expect(await insertCompanyStatements(db, [changed])).toBe(0);
    const [again] = await stored();
    expect(again).toMatchObject({ goodwill: "6", filedOnCapital: "1000" });
  });

  it("counts a stored row nothing new can fill as untouched", async () => {
    const db = getDb();
    await insertCompanyStatements(db, [statement()]);

    expect(await insertCompanyStatements(db, [statement()])).toBe(0);
  });

  it("fills a column still empty even when another new column was filled before", async () => {
    const db = getDb();
    await insertCompanyStatements(db, [statement({ goodwill: "6" })]);

    expect(
      await insertCompanyStatements(db, [statement({ goodwill: "60", intangibles: "5" })]),
    ).toBe(1);
    const [row] = await stored();
    expect(row).toMatchObject({ goodwill: "6", intangibles: "5" });
  });

  it("counts a new version as an insert beside the one before it", async () => {
    const db = getDb();
    await insertCompanyStatements(db, [statement()]);

    expect(
      await insertCompanyStatements(db, [statement({ version: 2, ebitYearToDate: "41" })]),
    ).toBe(1);
    expect((await stored()).map((row) => [row.version, row.ebitYearToDate]).sort()).toEqual([
      [1, "40"],
      [2, "41"],
    ]);
  });
});

describe("companyStatementsForSnapshot", () => {
  it("returns every company's statements delivered before the session, within the window", async () => {
    const db = getDb();
    await insertCompanyStatements(db, [
      statement({ periodEnd: "2026-06-30", deliveredOn: "2026-08-10" }),
      statement({ periodEnd: "2026-09-30", deliveredOn: "2026-11-12" }),
      statement({ periodEnd: "2026-09-30", version: 2, deliveredOn: "2026-11-13" }),
      statement({ periodEnd: "2024-09-22", deliveredOn: "2024-11-10" }),
      statement({ periodEnd: "2024-09-21", deliveredOn: "2024-11-10" }),
      statement({
        cnpj: OTHER_COMPANY,
        periodEnd: "2026-03-31",
        deliveredOn: "2026-05-10",
        ...NEW_LINES,
      }),
    ]);

    const statements = await companyStatementsForSnapshot(db, "2026-12-01");
    const selected = statements.filter((row) => [COMPANY, OTHER_COMPANY].includes(row.cnpj));
    expect(selected.map((row) => [row.cnpj, row.periodEnd, row.version])).toEqual([
      [COMPANY, "2024-09-22", 1],
      [COMPANY, "2026-06-30", 1],
      [COMPANY, "2026-09-30", 1],
      [COMPANY, "2026-09-30", 2],
      [OTHER_COMPANY, "2026-03-31", 1],
    ]);
    expect(selected.at(-1)).toMatchObject(NEW_LINES);

    const onDelivery = await companyStatementsForSnapshot(db, "2026-11-13");
    expect(
      onDelivery
        .filter((row) => row.cnpj === COMPANY && row.periodEnd === "2026-09-30")
        .map((row) => row.version),
    ).toEqual([1]);
  });
});
