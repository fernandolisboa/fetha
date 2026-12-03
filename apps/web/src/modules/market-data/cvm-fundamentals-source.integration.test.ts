import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { zipSync } from "fflate";
import { and, eq, inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { companyStatements, cvmStatementFiles } from "./schema";

import { backfillCvmFundamentals, ingestCvmFundamentals } from "./cvm-fundamentals-source";
import { fundamentalsAsOf, trailingTwelveMonths } from "./fundamentals";
import { companyStatementsDeliveredBy } from "./repositories/company-statement-repository";

const FIXTURES = path.join(import.meta.dirname, "adapters", "cvm", "fixtures", "statements");
const PETROBRAS = "33000167000101";
const VALE = "33592510000154";
const LONGDIS = "02338534000158";
const BANCO_DO_BRASIL = "00000000000191";
const TIM = "02421421000111";
const FIXTURE_CNPJS = [PETROBRAS, VALE, LONGDIS, BANCO_DO_BRASIL, TIM];
const JUNE_NIGHT = new Date("2026-06-15T23:00:00.000Z");
const NO_DEADLINE = Number.POSITIVE_INFINITY;
const FIRST_SNAPSHOT = "Sun, 22 Nov 2026 11:05:52 GMT";
const SECOND_SNAPSHOT = "Sun, 29 Nov 2026 11:05:52 GMT";

type Entries = Record<string, Uint8Array>;

function fixtureEntries(directory: string): Entries {
  const folder = path.join(FIXTURES, directory);
  return Object.fromEntries(
    readdirSync(folder).map((name) => [
      name,
      new Uint8Array(readFileSync(path.join(folder, name))),
    ]),
  );
}

// The week before Vale restated its first quarter: the index lists only the
// first version, and the statement entries carry it with a different EBIT.
function snapshotBeforeValeRestated(): Entries {
  const entries = fixtureEntries("itr-2025");
  const valeQ1 = "33.592.510/0001-54;2025-03-31;";
  for (const [name, bytes] of Object.entries(entries)) {
    const lines = Buffer.from(bytes).toString("latin1").split("\n");
    const rewritten =
      name === "itr_cia_aberta_2025.csv"
        ? lines.filter((line) => !(line.startsWith(valeQ1) && line.includes(";2;")))
        : lines.map((line) =>
            line.startsWith(valeQ1)
              ? line
                  .replace(`${valeQ1}2;`, `${valeQ1}1;`)
                  .replace(/;3\.05;([^;]*);[^;]*;/, ";3.05;$1;1000.0000000000;")
              : line,
          );
    entries[name] = new Uint8Array(Buffer.from(rewritten.join("\n"), "latin1"));
  }
  return entries;
}

interface Served {
  itr?: Record<number, { entries: Entries; lastModified: string }>;
  dfp?: Record<number, { entries: Entries; lastModified: string }>;
}

function cvmFetch(served: Served): { fetchImpl: typeof fetch; requests: string[] } {
  const requests: string[] = [];
  const fetchImpl = ((input: string, init?: RequestInit) => {
    const ifModifiedSince = new Headers(init?.headers).get("if-modified-since");
    requests.push(ifModifiedSince ? `${input} if-modified-since` : input);
    const match = /\/(ITR|DFP)\/DADOS\/\w+_(\d{4})\.zip$/.exec(input);
    const form = match?.[1] === "ITR" ? "itr" : "dfp";
    const file = match ? served[form]?.[Number(match[2])] : undefined;
    if (!file) {
      return Promise.resolve(new Response("not found", { status: 404 }));
    }
    if (ifModifiedSince === file.lastModified) {
      return Promise.resolve(new Response(null, { status: 304 }));
    }
    return Promise.resolve(
      new Response(zipSync(file.entries), {
        status: 200,
        headers: { "last-modified": file.lastModified },
      }),
    );
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

const RECORDED: Served = {
  itr: {
    2025: { entries: fixtureEntries("itr-2025"), lastModified: SECOND_SNAPSHOT },
    2026: { entries: fixtureEntries("itr-2026"), lastModified: SECOND_SNAPSHOT },
  },
  dfp: { 2025: { entries: fixtureEntries("dfp-2025"), lastModified: SECOND_SNAPSHOT } },
};

async function cleanup(): Promise<void> {
  const db = getDb();
  await db.delete(companyStatements).where(inArray(companyStatements.cnpj, FIXTURE_CNPJS));
  await db.delete(cvmStatementFiles);
}

beforeEach(cleanup);
afterEach(cleanup);

describe("ingestCvmFundamentals", () => {
  it("stores the recorded statements with their amounts exact and marks each file read", async () => {
    const db = getDb();
    const { fetchImpl } = cvmFetch(RECORDED);

    const result = await ingestCvmFundamentals(db, JUNE_NIGHT, fetchImpl, NO_DEADLINE);

    expect(result).toBe(15);
    const [petrobrasQ3] = await db
      .select()
      .from(companyStatements)
      .where(
        and(eq(companyStatements.cnpj, PETROBRAS), eq(companyStatements.periodEnd, "2025-09-30")),
      );
    expect(petrobrasQ3).toMatchObject({
      form: "itr",
      version: 1,
      deliveredOn: "2025-11-06",
      chart: "standard",
      basis: "consolidated",
      ebitQuarter: "43635000000",
      ebitYearToDate: "117143000000",
      totalAssets: "1212038000000",
      sharesOn: "7442231382",
      sharesPn: "5446501379",
      shareCountScale: "unit",
    });
    const [longdisQ3] = await db
      .select()
      .from(companyStatements)
      .where(
        and(eq(companyStatements.cnpj, LONGDIS), eq(companyStatements.periodEnd, "2025-09-30")),
      );
    expect(longdisQ3).toMatchObject({ basis: "individual", cash: "1", ebitQuarter: "-26292" });
    const files = await db.select().from(cvmStatementFiles);
    expect(Object.fromEntries(files.map((file) => [file.file, file.lastModified]))).toEqual({
      "itr_cia_aberta_2026.zip": SECOND_SNAPSHOT,
      "dfp_cia_aberta_2025.zip": SECOND_SNAPSHOT,
      "itr_cia_aberta_2025.zip": SECOND_SNAPSHOT,
      "dfp_cia_aberta_2026.zip": null,
    });
  });

  it("reads nothing again while a file's Last-Modified has not changed", async () => {
    const db = getDb();
    await ingestCvmFundamentals(db, JUNE_NIGHT, cvmFetch(RECORDED).fetchImpl, NO_DEADLINE);
    const { fetchImpl, requests } = cvmFetch(RECORDED);

    const result = await ingestCvmFundamentals(db, JUNE_NIGHT, fetchImpl, NO_DEADLINE);

    expect(result).toBe(0);
    expect(requests).toEqual([
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_2026.zip if-modified-since",
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_2025.zip if-modified-since",
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_2025.zip if-modified-since",
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_2026.zip",
    ]);
  });

  it("reads a file read under an older lines version again, filling only the new lines", async () => {
    const db = getDb();
    await ingestCvmFundamentals(db, JUNE_NIGHT, cvmFetch(RECORDED).fetchImpl, NO_DEADLINE);
    await db
      .update(companyStatements)
      .set({
        ebitYearToDate: "1",
        equityMethodIncomeYearToDate: null,
        intangibles: null,
        nonControllingInterest: null,
        filedOnCapital: null,
      })
      .where(inArray(companyStatements.cnpj, FIXTURE_CNPJS));
    await db.update(cvmStatementFiles).set({ linesVersion: 1 });
    const { fetchImpl, requests } = cvmFetch(RECORDED);

    const result = await ingestCvmFundamentals(db, JUNE_NIGHT, fetchImpl, NO_DEADLINE);

    expect(result).toBe(15);
    expect(requests.every((request) => !request.endsWith("if-modified-since"))).toBe(true);
    const [petrobrasQ3] = await db
      .select()
      .from(companyStatements)
      .where(
        and(eq(companyStatements.cnpj, PETROBRAS), eq(companyStatements.periodEnd, "2025-09-30")),
      );
    expect(petrobrasQ3).toMatchObject({
      ebitYearToDate: "1",
      equityMethodIncomeYearToDate: "933000000",
      intangibles: "13391000000",
      nonControllingInterest: "2027000000",
      filedOnCapital: "7442231382",
    });
    const files = await db.select().from(cvmStatementFiles);
    expect(files.map((file) => file.linesVersion)).toEqual([2, 2, 2, 2]);

    const third = cvmFetch(RECORDED);
    expect(await ingestCvmFundamentals(db, JUNE_NIGHT, third.fetchImpl, NO_DEADLINE)).toBe(0);
    expect(third.requests.filter((request) => request.endsWith("if-modified-since"))).toHaveLength(
      3,
    );
  });

  it("keeps a restated period's old version visible until the new one's delivery date", async () => {
    const db = getDb();
    const before = cvmFetch({
      itr: { 2025: { entries: snapshotBeforeValeRestated(), lastModified: FIRST_SNAPSHOT } },
    });
    await ingestCvmFundamentals(db, JUNE_NIGHT, before.fetchImpl, NO_DEADLINE);
    await ingestCvmFundamentals(db, JUNE_NIGHT, cvmFetch(RECORDED).fetchImpl, NO_DEADLINE);

    const stored = await db
      .select({ version: companyStatements.version, ebit: companyStatements.ebitYearToDate })
      .from(companyStatements)
      .where(eq(companyStatements.cnpj, VALE));
    expect(stored).toHaveLength(2);

    const visibleOn = async (date: string) =>
      fundamentalsAsOf(await companyStatementsDeliveredBy(db, VALE, date), VALE, date);
    expect(await visibleOn("2025-04-23")).toEqual([]);
    expect((await visibleOn("2025-04-24")).map((s) => [s.version, s.ebitYearToDate])).toEqual([
      [1, "1000000"],
    ]);
    const restated = await visibleOn("2025-04-25");
    expect(restated.map((s) => s.version)).toEqual([2]);
    expect(restated[0]?.ebitYearToDate).not.toBe("1000000");
  });

  it("derives Petrobras' trailing EBIT from what is stored, as of a date", async () => {
    const db = getDb();
    await ingestCvmFundamentals(db, JUNE_NIGHT, cvmFetch(RECORDED).fetchImpl, NO_DEADLINE);

    const stored = await companyStatementsDeliveredBy(db, PETROBRAS, "2026-06-01");
    const trailing = trailingTwelveMonths(fundamentalsAsOf(stored, PETROBRAS, "2026-06-01"));

    expect(trailing?.periodEnd).toBe("2026-03-31");
    expect(trailing?.ebit?.toFixed()).toBe("143858000000");
  });

  it("leaves every file for the next run once its file deadline has passed", async () => {
    const db = getDb();
    const { fetchImpl, requests } = cvmFetch(RECORDED);

    const result = await ingestCvmFundamentals(db, JUNE_NIGHT, fetchImpl, 0);

    expect(result).toEqual({ rowCount: 0, pending: true });
    expect(requests).toEqual([]);
  });

  it("keeps the rows it skipped in the files it read before the deadline passed", async () => {
    const db = getDb();
    const entries = fixtureEntries("itr-2026");
    const results = "itr_cia_aberta_DRE_con_2026.csv";
    const malformed =
      "33.000.167/0001-01;2026-03-31;1;PETROLEO BRASILEIRO S.A. PETROBRAS;009512;DF Consolidado - Demonstração do Resultado;REAL;MIL;ÚLTIMO;2026-01-01;2026-03-31;3.05;Conta;x;S\r\n";
    entries[results] = new Uint8Array(
      Buffer.concat([Buffer.from(entries[results] ?? []), Buffer.from(malformed, "latin1")]),
    );
    const { fetchImpl: served } = cvmFetch({
      itr: { 2026: { entries, lastModified: SECOND_SNAPSHOT } },
    });
    const fileDeadline = Date.now() + 200;
    const fetchImpl = (async (input: string, init?: RequestInit) => {
      while (Date.now() <= fileDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return served(input, init);
    }) as typeof fetch;

    const result = await ingestCvmFundamentals(db, JUNE_NIGHT, fetchImpl, fileDeadline);

    expect(result).toMatchObject({ pending: true, skippedRows: 1 });
  });

  it("fails the run on a CVM outage and marks no file read", async () => {
    const db = getDb();
    const down = (() =>
      Promise.resolve(new Response("down", { status: 503 }))) as unknown as typeof fetch;

    await expect(ingestCvmFundamentals(db, JUNE_NIGHT, down, NO_DEADLINE)).rejects.toThrow(
      /CVM fetch failed/,
    );
    expect(await db.select().from(cvmStatementFiles)).toEqual([]);
  });
});

describe("backfillCvmFundamentals", () => {
  it("reads one year per call, newest first, down to 2019, then nothing", async () => {
    const db = getDb();
    const { fetchImpl, requests } = cvmFetch({});

    for (let call = 0; call < 7; call += 1) {
      await backfillCvmFundamentals(db, JUNE_NIGHT, fetchImpl);
    }

    const years = requests.map((url) => /_(\d{4})\.zip$/.exec(url)?.[1]);
    expect(years).toEqual([
      "2024",
      "2024",
      "2023",
      "2023",
      "2022",
      "2022",
      "2021",
      "2021",
      "2020",
      "2020",
      "2019",
      "2019",
    ]);
  });

  it("reads a year again while either of its files was read under an older lines version", async () => {
    const db = getDb();
    await db.insert(cvmStatementFiles).values([
      { file: "itr_cia_aberta_2024.zip", lastModified: FIRST_SNAPSHOT, linesVersion: 2 },
      { file: "dfp_cia_aberta_2024.zip", lastModified: FIRST_SNAPSHOT, linesVersion: 1 },
    ]);
    const { fetchImpl, requests } = cvmFetch({});

    await backfillCvmFundamentals(db, JUNE_NIGHT, fetchImpl);
    await backfillCvmFundamentals(db, JUNE_NIGHT, fetchImpl);

    expect(requests.map((url) => /\/(\w+_\d{4})\.zip$/.exec(url)?.[1])).toEqual([
      "dfp_cia_aberta_2024",
      "itr_cia_aberta_2023",
      "dfp_cia_aberta_2023",
    ]);
  });

  it("stores the year's statements like the nightly read does", async () => {
    const db = getDb();
    const renamed = (entries: Entries, from: string, to: string): Entries =>
      Object.fromEntries(
        Object.entries(entries).map(([name, bytes]) => [name.replace(from, to), bytes]),
      );
    const { fetchImpl } = cvmFetch({
      itr: {
        2024: {
          entries: renamed(fixtureEntries("itr-2025"), "2025", "2024"),
          lastModified: SECOND_SNAPSHOT,
        },
      },
    });

    const result = await backfillCvmFundamentals(db, JUNE_NIGHT, fetchImpl);

    expect(result).toBe(10);
  });
});
