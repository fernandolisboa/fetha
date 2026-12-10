"use server";

import { revalidatePath } from "next/cache";

import { getDb } from "@/db/client";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";

import { parseMovementRows, type MovementSkipReason } from "./b3-import/parse-movement";
import { readFirstSheet } from "./b3-import/read-xlsx";
import { CashEntriesRepository } from "./cash-entries-repository";
import { PortfoliosRepository } from "./portfolios-repository";

// Mirrors `importFillsAction`'s own caps and rate limit (docs/adr/0021 item 7, docs/adr/0091): a
// year of B3 proventos is a few dozen kilobytes.
const MAX_IMPORT_BYTES = 1024 * 1024;
const IMPORT_RATE_LIMIT = { windowSeconds: 60, max: 10 };

export type ImportCashEntriesResult =
  | {
      status: "ok";
      inserted: number;
      alreadyImported: number;
      skipped: Record<MovementSkipReason, number>;
    }
  | {
      status: "error";
      error: "no_file" | "too_large" | "not_xlsx" | "missing_columns" | "rate_limited";
    }
  | { status: "error"; error: "invalid_row"; row: number };

async function withinRateLimit(email: string): Promise<boolean> {
  try {
    await enforceAccountRateLimit(
      getDb(),
      email,
      "portfolio/import-cash-entries",
      IMPORT_RATE_LIMIT,
    );
    return true;
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return false;
    }
    throw error;
  }
}

export async function importCashEntriesAction(
  formData: FormData,
): Promise<ImportCashEntriesResult> {
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return { status: "error" as const, error: "no_file" as const };
    }
    if (file.size > MAX_IMPORT_BYTES) {
      return { status: "error" as const, error: "too_large" as const };
    }
    const sheet = readFirstSheet(new Uint8Array(await file.arrayBuffer()));
    if (!sheet.ok) {
      return { status: "error" as const, error: "not_xlsx" as const };
    }
    const parsed = parseMovementRows(sheet.rows);
    if (!parsed.ok) {
      return parsed.error === "invalid_row"
        ? { status: "error" as const, error: "invalid_row" as const, row: parsed.row }
        : { status: "error" as const, error: "missing_columns" as const };
    }

    // The B3 "Movimentação" export is the real portfolio's ledger only (docs/adr/0085 "Paper
    // fills", docs/adr/0091): a paper portfolio is credited by `creditPaperDistributions`
    // instead, never by an import, so this never reads a client-supplied portfolio id.
    const real = await new PortfoliosRepository(getDb(), user).real();
    const repository = new CashEntriesRepository(getDb(), user, real);
    const { inserted } = await repository.insertMany(parsed.entries);
    revalidatePath("/carteira");
    return {
      status: "ok" as const,
      inserted,
      alreadyImported: parsed.entries.length - inserted,
      skipped: parsed.skipped,
    };
  });
}
