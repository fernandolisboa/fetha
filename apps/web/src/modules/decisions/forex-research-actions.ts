"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AnalysisVerdictDecision, ForexResearchAlert } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { loadForexResearchFacts } from "@/modules/forex";
import { resolveAnalysisModelForCurrentUser } from "@/modules/ai-models";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";

import { createAnthropicAnalysisClient } from "./analysis-model";
import { MONTHLY_ANALYSIS_CAP } from "./analyses-repository";
import { requestForexResearch } from "./forex-research-service";
import { t } from "./strings";

const REQUEST_RATE_LIMIT = { windowSeconds: 60, max: 3 };

const ideaIdsSchema = z.array(z.uuid()).min(1).max(20);

export interface ForexOpinionVerdictView {
  ideaId: string;
  verdict: AnalysisVerdictDecision;
  justification: string;
  alerts: string[];
}

export type AskForexOpinionStatus =
  | "ok"
  | "invalid"
  | "no_key"
  | "key_unreadable"
  | "cap_reached"
  | "rate_limited"
  | "rejected"
  | "failed"
  | "nothing_to_judge";

// A serialisable view of the opinion (docs/adr/0090 section 14): the verdicts are always an
// array, present only once storage succeeded; every other outcome is a fixed pt-BR notice, never
// a thrown error.
export interface AskForexOpinionActionResult {
  status: AskForexOpinionStatus;
  overview?: string;
  verdicts: ForexOpinionVerdictView[];
  notice?: string;
}

function invalid(): AskForexOpinionActionResult {
  return { status: "invalid", verdicts: [] };
}

function notice(status: AskForexOpinionStatus, notice: string): AskForexOpinionActionResult {
  return { status, verdicts: [], notice };
}

const n = t.forexResearch.notices;

// "Pedir a opinião do Fetha" (docs/adr/0090 section 14): the session user's own ideas among the
// given ids, the user's own key and model family (ADR-0068), under the monthly cap and the
// per-minute floor every paid analysis call has. The key is checked before the per-minute token
// is spent: a user with no key never calls, and the token is never spent for nothing.
export async function askForexOpinionAction(
  ideaIds: unknown,
): Promise<AskForexOpinionActionResult> {
  const parsed = ideaIdsSchema.safeParse(ideaIds);
  if (!parsed.success) return invalid();

  return withAuthenticatedAction(async () => {
    const user = await requireUser();

    const choice = await resolveAnalysisModelForCurrentUser("forex_research");
    if (choice.status === "own_key_missing") return notice("no_key", n.noKeyBefore + n.noKeyLink);
    if (choice.status === "own_key_unreadable") {
      return notice("key_unreadable", n.keyUnreadableBefore);
    }

    try {
      await enforceAccountRateLimit(getDb(), user.email, "analyses/request", REQUEST_RATE_LIMIT);
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return notice("rate_limited", n.rateLimited);
      }
      throw error;
    }

    const result = await requestForexResearch(
      {
        db: getDb(),
        user,
        client: createAnthropicAnalysisClient(choice.apiKey),
        model: choice.model,
        family: choice.family,
        onRejected: choice.markRejected,
        loadFacts: async (ids) => loadForexResearchFacts(user, ids),
      },
      { ideaIds: parsed.data },
    );

    if (result.status !== "accepted") {
      if (result.status === "not_ready") return notice("nothing_to_judge", n.nothingToJudge);
      if (result.status === "cap_reached") {
        return notice("cap_reached", n.capReached(MONTHLY_ANALYSIS_CAP));
      }
      if (result.status === "rejected") return notice("rejected", n.rejected);
      return notice("failed", n.failed);
    }

    revalidatePath("/forex");
    return {
      status: "ok",
      overview: result.overview,
      verdicts: result.verdicts.map((verdict) => ({
        ideaId: verdict.ideaId,
        verdict: verdict.verdict,
        justification: verdict.justification,
        alerts: verdict.alerts.map((alert: ForexResearchAlert) => t.forexResearch.alerts[alert]),
      })),
    };
  });
}
