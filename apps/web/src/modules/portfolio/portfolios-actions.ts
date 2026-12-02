"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDb } from "@/db/client";
import { parseCentavosInput } from "@/lib/format/parse-money";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";

import { idSchema } from "./id-schema";
import { portfolioNameSchema } from "./paper-simulation";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";

export type PaperPortfolioActionResult =
  | { status: "ok"; portfolioId: string }
  | { status: "error"; error: "invalid_input" | "not_found" | "cap_reached" | "rate_limited" };

const WRITE_RATE_LIMIT = { windowSeconds: 60, max: 60 };

async function withinRateLimit(email: string): Promise<boolean> {
  try {
    await enforceAccountRateLimit(getDb(), email, "portfolio/write", WRITE_RATE_LIMIT);
    return true;
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return false;
    }
    throw error;
  }
}

const createInputSchema = z.strictObject({
  name: portfolioNameSchema,
  startingCash: z.string().max(32),
});

export async function createPaperPortfolioAction(
  input: unknown,
): Promise<PaperPortfolioActionResult> {
  const parsed = createInputSchema.safeParse(input);
  const startingCash = parsed.success ? parseCentavosInput(parsed.data.startingCash) : null;
  if (!parsed.success || startingCash === null || startingCash <= 0) {
    return { status: "error", error: "invalid_input" };
  }
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email))) {
      return { status: "error" as const, error: "rate_limited" as const };
    }
    const created = await new PortfoliosRepository(getDb(), user).createPaper({
      name: parsed.data.name,
      startingCashCentavos: startingCash,
    });
    if (!created.ok) {
      return { status: "error" as const, error: created.reason };
    }
    revalidatePath("/carteira");
    return { status: "ok" as const, portfolioId: created.portfolio.id };
  });
}

const targetSchema = z.strictObject({ portfolioId: idSchema });
const renameInputSchema = z.strictObject({ portfolioId: idSchema, name: portfolioNameSchema });

type PaperWrite = (
  repository: PortfoliosRepository,
  portfolio: PortfolioRef,
) => Promise<{ ok: true } | { ok: false; reason: "not_found" | "cap_reached" }>;

// The real portfolio is never renamed, archived or restored (docs/adr/0083 item 6): every write
// here resolves the id through the session user and refuses anything but one of their paper
// portfolios.
async function writePaper(portfolioId: string, write: PaperWrite) {
  return withAuthenticatedAction(async (): Promise<PaperPortfolioActionResult> => {
    const user = await requireUser();
    if (!(await withinRateLimit(user.email))) {
      return { status: "error", error: "rate_limited" };
    }
    const repository = new PortfoliosRepository(getDb(), user);
    const portfolio = await repository.resolve(portfolioId);
    if (portfolio?.kind !== "paper") {
      return { status: "error", error: "not_found" };
    }
    const result = await write(repository, portfolio);
    if (!result.ok) {
      return { status: "error", error: result.reason };
    }
    revalidatePath("/carteira");
    return { status: "ok", portfolioId };
  });
}

export async function renamePaperPortfolioAction(
  input: unknown,
): Promise<PaperPortfolioActionResult> {
  const parsed = renameInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };
  return writePaper(parsed.data.portfolioId, (repository, portfolio) =>
    repository.rename(portfolio, parsed.data.name),
  );
}

export async function archivePaperPortfolioAction(
  input: unknown,
): Promise<PaperPortfolioActionResult> {
  const parsed = targetSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };
  return writePaper(parsed.data.portfolioId, (repository, portfolio) =>
    repository.archive(portfolio),
  );
}

export async function restorePaperPortfolioAction(
  input: unknown,
): Promise<PaperPortfolioActionResult> {
  const parsed = targetSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };
  return writePaper(parsed.data.portfolioId, (repository, portfolio) =>
    repository.restore(portfolio),
  );
}
