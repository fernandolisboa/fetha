"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  confidenceSchema,
  sessionDateSchema,
  thesisClaimSchema,
  tickerSchema,
  type SessionDate,
} from "@fetha/contracts";
import { decisionKinds } from "@fetha/engine";

import { getDb } from "@/db/client";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  forCurrentUser,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";
import { DEFAULT_COST_MODEL } from "@/modules/backtests";
import {
  ContemplatedOperationNotFoundError,
  getMyHeldOperation,
  getMyOperation,
  HeldOperationNotFoundError,
} from "@/modules/portfolio";
import {
  getSuggestion,
  newestReadSession,
  recipeStructureById,
  SuggestionNotFoundError,
  suggestionValidity,
} from "@/modules/radar";
import {
  getMySignal,
  getStructures,
  markSignalReadAction,
  SignalNotFoundError,
} from "@/modules/strategies";

import { allowedDecisionKinds, journalOriginKinds, type JournalOriginKind } from "./allowed-kinds";
import {
  DecisionsRepository,
  DuplicateSignalDecisionError,
  InvalidHorizonError,
  UnknownOperationError,
  type RecordDecisionInput,
} from "./decisions-repository";
import { horizonChecker } from "./horizon-status";
import { ResearchRepository } from "./research-repository";
import type { DecisionInputs } from "./inputs";

const recordInputSchema = z.strictObject({
  originKind: z.enum(journalOriginKinds),
  targetId: z.string().min(1).max(200),
  kind: z.enum(decisionKinds),
  rationale: z.string().trim().min(1).max(2000),
  claim: thesisClaimSchema.nullable(),
  confidence: confidenceSchema,
  horizon: sessionDateSchema,
});

export type RecordDecisionActionInput = z.infer<typeof recordInputSchema>;

export type RecordDecisionResult =
  | { status: "ok"; decisionId: string }
  | {
      status: "error";
      error:
        | "invalid"
        | "not_found"
        | "not_allowed"
        | "duplicate"
        | "archived"
        | "horizon_in_past"
        | "horizon_session_closed"
        | "rate_limited"
        | "backdated_study"
        | "unavailable";
    };

// A decision every user might record a handful of times a day, not a
// bulk-write endpoint: the same shape and window as `operations/save`
// (portfolio's operations-actions.ts).
const RECORD_RATE_LIMIT = { windowSeconds: 60, max: 20 };

// docs/adr/0073: a decision is scored at the suggestion's scanned close, so answering one after
// the radar has read a newer close would be answering with hindsight.
class SuggestionArchivedError extends Error {
  constructor() {
    super("This suggestion is archived");
    this.name = "SuggestionArchivedError";
  }
}

class ResearchIdeaNotFoundError extends Error {
  constructor() {
    super("Research idea not found");
    this.name = "ResearchIdeaNotFoundError";
  }
}

// docs/adr/0092 "Hindsight": a backdated operation's outcome is known when it is recorded.
class BackdatedStudyError extends Error {
  constructor() {
    super("A backdated operation is a study, never a decision origin");
    this.name = "BackdatedStudyError";
  }
}

class KindNotAllowedError extends Error {
  constructor() {
    super("This decision kind is not allowed for this origin");
    this.name = "KindNotAllowedError";
  }
}

export async function recordDecisionAction(
  input: RecordDecisionActionInput,
): Promise<RecordDecisionResult> {
  const parsed = recordInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid" };
  }
  const { originKind, targetId, kind, rationale, claim, confidence, horizon } = parsed.data;

  // Checked before writing anything:
  // a horizon that was valid when the form loaded but has since crossed
  // into yesterday (or a client that skips its own validation) gets a
  // typed, friendly result here rather than an unhandled 23514 from the
  // `decisions_horizon_on_or_after_decided_check` constraint, which stays
  // in place as the hard guarantee behind this soft check.
  const horizonStatus = await horizonChecker(getDb(), new Date())(horizon);
  if (horizonStatus !== "open") {
    return {
      status: "error",
      error: horizonStatus === "in_past" ? "horizon_in_past" : "horizon_session_closed",
    };
  }

  try {
    const decisionId = await withAuthenticatedAction(async () => {
      const user = await requireUser();
      await enforceAccountRateLimit(getDb(), user.email, "decisions/record", RECORD_RATE_LIMIT);

      const repository = await forCurrentUser(getDb(), DecisionsRepository);

      const { recordInput, markSignalIdWhenAnswered } = await buildRecordInput({
        originKind,
        targetId,
        kind,
        rationale,
        claim,
        confidence,
        horizon,
      });

      const recorded = await repository.record(recordInput);

      if (markSignalIdWhenAnswered) {
        // Not the same transaction as the insert above:
        // `markSignalReadAction` only reaches `SignalsRepository` through
        // strategies' own entry point, which takes no transaction handle,
        // and widening the shared `UserScopedRepository`'s `db` parameter
        // to accept one so every module's repository could join a
        // cross-module transaction is a much bigger change than this
        // ticket's scope. The failure mode this would guard is narrow: the
        // journal (the source of truth `SignalRow` renders from) already
        // has the decision either way, so a mark-read failure only ever
        // leaves the unread *count* briefly stale, never a duplicate or
        // lost decision — swallowed here rather than turning an already-
        // recorded decision into a thrown error for the user.
        await markSignalReadAction({ signalId: markSignalIdWhenAnswered }).catch(() => undefined);
      }

      return recorded.id;
    });

    revalidatePath("/sinais");
    revalidatePath("/carteira");
    revalidatePath("/diario");
    revalidatePath("/");
    revalidatePath("/sugestoes/[id]", "page");
    return { status: "ok", decisionId };
  } catch (error) {
    if (
      error instanceof SignalNotFoundError ||
      error instanceof ContemplatedOperationNotFoundError ||
      error instanceof HeldOperationNotFoundError ||
      error instanceof SuggestionNotFoundError ||
      error instanceof ResearchIdeaNotFoundError ||
      error instanceof UnknownOperationError
    ) {
      return { status: "error", error: "not_found" };
    }
    if (error instanceof KindNotAllowedError) {
      return { status: "error", error: "not_allowed" };
    }
    if (error instanceof BackdatedStudyError) {
      return { status: "error", error: "backdated_study" };
    }
    if (error instanceof DuplicateSignalDecisionError) {
      return { status: "error", error: "duplicate" };
    }
    if (error instanceof SuggestionArchivedError) {
      return { status: "error", error: "archived" };
    }
    if (error instanceof InvalidHorizonError) {
      return { status: "error", error: "horizon_in_past" };
    }
    if (error instanceof AccountRateLimitExceededError) {
      return { status: "error", error: "rate_limited" };
    }
    throw error;
  }
}

async function currentRadarSession(): Promise<SessionDate | null> {
  const session = await newestReadSession(getDb());
  return session === null ? null : sessionDateSchema.parse(session);
}

interface BuildRecordInputArgs {
  originKind: JournalOriginKind;
  targetId: string;
  kind: (typeof decisionKinds)[number];
  rationale: string;
  claim: RecordDecisionActionInput["claim"];
  confidence: RecordDecisionActionInput["confidence"];
  horizon: RecordDecisionActionInput["horizon"];
}

async function buildRecordInput({
  originKind,
  targetId,
  kind,
  rationale,
  claim,
  confidence,
  horizon,
}: BuildRecordInputArgs): Promise<{
  recordInput: RecordDecisionInput;
  markSignalIdWhenAnswered: string | null;
}> {
  if (originKind === "signal") {
    const signal = await getMySignal(targetId);
    if (!allowedDecisionKinds({ kind: "signal", signalKind: signal.kind }).includes(kind)) {
      throw new KindNotAllowedError();
    }
    const inputs: DecisionInputs = {
      originKind: "signal",
      strategyName: signal.strategyName,
      ticker: signal.ticker,
      session: signal.session,
      kind: signal.kind,
      indicators: signal.indicators,
      proposal: signal.proposal,
      rule: signal.rule,
    };
    return {
      recordInput: {
        kind,
        originKind: "signal",
        signalId: signal.id,
        contemplatedOperationId: null,
        strategyVersionId: signal.strategyVersionId,
        inputs,
        rationale,
        claim,
        confidence,
        horizon,
        costModel: DEFAULT_COST_MODEL,
      },
      markSignalIdWhenAnswered: signal.id,
    };
  }

  if (originKind === "held_operation") {
    const held = await getMyHeldOperation(targetId);
    if (held.backdated) {
      throw new BackdatedStudyError();
    }
    if (!allowedDecisionKinds({ kind: "held_operation" }).includes(kind)) {
      throw new KindNotAllowedError();
    }
    const inputs: DecisionInputs = {
      originKind: "held_operation",
      underlying: held.underlying,
      expiry: held.expiry,
      openedAt: held.openedAt,
      legs: held.legs,
      fillIds: held.fillIds,
      portfolioKind: held.portfolioKind,
    };
    return {
      recordInput: {
        kind,
        originKind: "held_operation",
        signalId: null,
        contemplatedOperationId: null,
        operationId: held.id,
        strategyVersionId: null,
        inputs,
        rationale,
        claim,
        confidence,
        horizon,
        costModel: DEFAULT_COST_MODEL,
      },
      markSignalIdWhenAnswered: null,
    };
  }

  if (originKind === "suggestion") {
    const suggestion = await getSuggestion(targetId);
    if (!allowedDecisionKinds({ kind: "suggestion" }).includes(kind)) {
      throw new KindNotAllowedError();
    }
    if (suggestion.validity.archived) {
      throw new SuggestionArchivedError();
    }
    const inputs: DecisionInputs = {
      originKind: "suggestion",
      underlying: suggestion.underlying,
      recipeId: suggestion.recipeId,
      structureId: suggestion.structure.id,
      structureName: suggestion.structure.name,
      session: suggestion.session,
      expiry: suggestion.horizon,
      legs: suggestion.entryLegs,
      netPremiumCentavos: suggestion.pricing.netPremium,
      maxLossCentavos: suggestion.maxLoss,
      maxGainCentavos:
        suggestion.pricing.maxGain === "unbounded" ? null : suggestion.pricing.maxGain,
    };
    return {
      recordInput: {
        kind,
        originKind: "suggestion",
        signalId: null,
        contemplatedOperationId: null,
        suggestionId: suggestion.id,
        strategyVersionId: null,
        inputs,
        rationale,
        claim,
        confidence,
        horizon,
        costModel: DEFAULT_COST_MODEL,
      },
      markSignalIdWhenAnswered: null,
    };
  }

  if (originKind === "research_idea") {
    const idea = await (await forCurrentUser(getDb(), ResearchRepository)).findIdea(targetId);
    if (!idea) {
      throw new ResearchIdeaNotFoundError();
    }
    if (!allowedDecisionKinds({ kind: "research_idea" }).includes(kind)) {
      throw new KindNotAllowedError();
    }
    // Scored at the research's newest close like a suggestion (docs/adr/0073, docs/adr/0076):
    // answering after the radar read a newer close would be answering with hindsight.
    if (suggestionValidity(idea.newestClose, await currentRadarSession()).archived) {
      throw new SuggestionArchivedError();
    }
    const structure = recipeStructureById(idea.recipeId);
    const inputs: DecisionInputs = {
      originKind: "research_idea",
      underlying: tickerSchema.parse(idea.underlying),
      recipeId: idea.recipeId,
      structureId: structure?.id ?? idea.recipeId,
      structureName: structure?.name ?? idea.recipeId,
      session: idea.newestClose,
      expiry: idea.horizon,
      legs: idea.legs.map(({ role, side, ticker, quantity, price }) => ({
        role,
        side,
        ticker,
        quantity,
        entryPrice: price,
      })),
      netPremiumCentavos: idea.pricing.netPremium,
      maxLossCentavos: idea.pricing.maxLoss,
      maxGainCentavos: idea.pricing.maxGain === "unbounded" ? null : idea.pricing.maxGain,
    };
    return {
      recordInput: {
        kind,
        originKind: "research_idea",
        signalId: null,
        contemplatedOperationId: null,
        researchIdeaId: idea.id,
        strategyVersionId: null,
        inputs,
        rationale,
        claim,
        confidence,
        horizon,
        costModel: DEFAULT_COST_MODEL,
      },
      markSignalIdWhenAnswered: null,
    };
  }

  const operation = await getMyOperation(targetId);
  if (!allowedDecisionKinds({ kind: "contemplated_operation" }).includes(kind)) {
    throw new KindNotAllowedError();
  }
  const structures = await getStructures();
  const structureName =
    structures.find((structure) => structure.id === operation.structureId)?.name ??
    operation.structureId;
  const inputs: DecisionInputs = {
    originKind: "contemplated_operation",
    underlying: operation.underlying,
    structureId: operation.structureId,
    structureName,
    legs: operation.legs,
    session: operation.session,
    netPremiumCentavos: operation.netPremiumCentavos,
    maxLossCentavos: operation.maxLossCentavos,
    maxGainCentavos: operation.maxGainCentavos,
    breachedLimits: operation.breachedLimits,
  };
  return {
    recordInput: {
      kind,
      originKind: "contemplated_operation",
      signalId: null,
      contemplatedOperationId: operation.id,
      strategyVersionId: null,
      inputs,
      rationale,
      claim,
      confidence,
      horizon,
      costModel: DEFAULT_COST_MODEL,
    },
    markSignalIdWhenAnswered: null,
  };
}
