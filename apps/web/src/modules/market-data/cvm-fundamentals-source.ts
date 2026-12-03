import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";

import { fetchCompanyStatements, statementsFileName } from "./adapters/cvm/statements-fetch";
import type { RunResult } from "./ingest";
import {
  insertCompanyStatements,
  isReadAtCurrentLines,
  readCvmStatementFiles,
  recordCvmStatementFile,
  type CvmStatementFileRead,
} from "./repositories/company-statement-repository";
import type { StatementForm } from "./schema";

// The oldest year the owner's manual backfill reaches (docs/adr/0083).
const FIRST_BACKFILL_YEAR = 2019;

interface StatementFile {
  form: StatementForm;
  year: number;
}

interface FileRead {
  rowCount: number;
  skippedRows: number;
}

// The files a statement can still arrive in, most needed first: this year's
// quarters, last year's annual statements (delivered by March), then the
// restatements and late filers of last year's quarters and of this year's
// annual file (non-calendar fiscal years).
export function nightlyStatementFiles(year: number): StatementFile[] {
  return [
    { form: "itr", year },
    { form: "dfp", year: year - 1 },
    { form: "itr", year: year - 1 },
    { form: "dfp", year },
  ];
}

function fileName(file: StatementFile): string {
  return statementsFileName(file.form, file.year);
}

// A file read under an older lines version is requested unconditionally:
// its Last-Modified says nothing about the lines it was not read for.
function lastModifiedToSkip(read: CvmStatementFileRead | undefined): string | null {
  return isReadAtCurrentLines(read) ? (read?.lastModified ?? null) : null;
}

// One transaction per file: its statements and the Last-Modified that marks
// it read land together, so a run cut short reads the file again. The row
// count is statements inserted plus stored ones whose new lines were filled.
async function readStatementFile(
  db: Database,
  file: StatementFile,
  knownLastModified: string | null,
  today: string,
  fetchImpl: typeof fetch,
): Promise<FileRead> {
  const result = await fetchCompanyStatements(file.form, file.year, knownLastModified, fetchImpl);
  switch (result.status) {
    case "unchanged":
      return { rowCount: 0, skippedRows: 0 };
    case "absent":
      await recordCvmStatementFile(db, fileName(file), null);
      return { rowCount: 0, skippedRows: 0 };
    case "read": {
      // A delivery date past today is a garbled row (docs/adr/0060): it would
      // make the statement visible before it existed.
      const statements = result.parsed.statements.filter(
        (statement) => statement.deliveredOn <= today,
      );
      const rowCount = await db.transaction(async (tx) => {
        const inserted = await insertCompanyStatements(tx, statements);
        await recordCvmStatementFile(tx, fileName(file), result.lastModified);
        return inserted;
      });
      return {
        rowCount,
        skippedRows: result.parsed.skipped + result.parsed.statements.length - statements.length,
      };
    }
  }
}

function runResultOf(rowCount: number, skippedRows: number): RunResult {
  return skippedRows > 0 ? { rowCount, skippedRows } : rowCount;
}

// Reads the files a statement can still arrive in, one at a time, and stops
// starting new ones at `fileDeadline`: the files left are `pending`, and the
// next run reads them, while the ones already read answer 304 (docs/adr/0083).
export async function ingestCvmFundamentals(
  db: Database,
  now: Date,
  fetchImpl: typeof fetch,
  fileDeadline: number,
): Promise<RunResult> {
  const today = todaySaoPauloDate(now);
  const files = nightlyStatementFiles(Number(today.slice(0, 4)));
  const known = await readCvmStatementFiles(db, files.map(fileName));
  let rowCount = 0;
  let skippedRows = 0;
  for (const file of files) {
    if (Date.now() >= fileDeadline) {
      return { rowCount, pending: true, ...(skippedRows > 0 ? { skippedRows } : {}) };
    }
    const read = await readStatementFile(
      db,
      file,
      lastModifiedToSkip(known.get(fileName(file))),
      today,
      fetchImpl,
    );
    rowCount += read.rowCount;
    skippedRows += read.skippedRows;
  }
  return runResultOf(rowCount, skippedRows);
}

// The owner's manual trigger backfills one year per invocation (ITR and
// DFP), newest first, from two years ago down to 2019; a year counts as
// done once both its files were read under the current lines version, and
// 0 rows from a run means none is left (docs/adr/0083, 0087).
export async function backfillCvmFundamentals(
  db: Database,
  now: Date,
  fetchImpl: typeof fetch,
): Promise<RunResult> {
  const today = todaySaoPauloDate(now);
  const newestYear = Number(today.slice(0, 4)) - 2;
  const candidates: StatementFile[] = [];
  for (let year = newestYear; year >= FIRST_BACKFILL_YEAR; year -= 1) {
    candidates.push({ form: "itr", year }, { form: "dfp", year });
  }
  const read = await readCvmStatementFiles(db, candidates.map(fileName));
  const missing = candidates.filter((file) => !isReadAtCurrentLines(read.get(fileName(file))));
  const year = missing[0]?.year;
  let rowCount = 0;
  let skippedRows = 0;
  for (const file of missing.filter((candidate) => candidate.year === year)) {
    const result = await readStatementFile(db, file, null, today, fetchImpl);
    rowCount += result.rowCount;
    skippedRows += result.skippedRows;
  }
  return runResultOf(rowCount, skippedRows);
}
