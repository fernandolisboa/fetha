import {
  tickerSchema,
  type Centavos,
  type ContemplatedLeg,
  type Instant,
  type Ticker,
} from "@fetha/contracts";

import {
  ContemplatedOperationNotFoundError,
  getMyHeldOperation,
  getMyOperation,
  HeldOperationNotFoundError,
  readHeldOperationNow,
  readOperationNow,
  type ContemplatedOperation,
  type EntryPayoff,
  type HeldOperation,
  type OperationReading,
  type OperationReadingFailure,
} from "@/modules/portfolio";
import { getSuggestion, SuggestionNotFoundError, type SuggestionView } from "@/modules/radar";

import type { ChatOperationDraft } from "../types";
import type { ToolPrice } from "./prices";
import type { ChatToolContext } from "./tool";

export const NOT_AN_OPERATION = "The subject on the screen is not an operation.";
export const OPERATION_GONE = "The operation is no longer there.";

// The operation on the screen, read again through the module that owns it, which takes the user
// from the session (docs/adr/0097 section 1).
export type OperationSubject = { underlying: Ticker; legs: ContemplatedLeg[] } & (
  | { kind: "held_operation"; held: HeldOperation }
  | { kind: "contemplated_operation"; operation: ContemplatedOperation }
  | { kind: "suggestion"; suggestion: SuggestionView }
  | { kind: "draft_operation"; draft: ChatOperationDraft }
);

async function load(subject: ChatToolContext["subject"]): Promise<OperationSubject | null> {
  switch (subject.kind) {
    case "asset":
    case "option":
    case "exchange_rate":
      return null;
    case "held_operation": {
      const held = await getMyHeldOperation(subject.id);
      return {
        kind: subject.kind,
        underlying: held.underlying,
        legs: held.legs.map(({ role, side, ticker, quantity }) => ({
          role,
          side,
          ticker,
          quantity,
        })),
        held,
      };
    }
    case "contemplated_operation": {
      const operation = await getMyOperation(subject.id);
      return {
        kind: subject.kind,
        underlying: tickerSchema.parse(operation.underlying),
        legs: operation.legs,
        operation,
      };
    }
    case "suggestion": {
      const suggestion = await getSuggestion(subject.id);
      return {
        kind: subject.kind,
        underlying: tickerSchema.parse(suggestion.underlying),
        legs: suggestion.pricing.legs.map((valuation) => valuation.leg),
        suggestion,
      };
    }
    case "draft_operation":
      return {
        kind: subject.kind,
        underlying: tickerSchema.parse(subject.ticker),
        legs: subject.draft.legs,
        draft: subject.draft,
      };
  }
}

// An operation that is closed, deleted or another user's, whichever module owns it.
export function isOperationNotFound(error: unknown): boolean {
  return (
    error instanceof HeldOperationNotFoundError ||
    error instanceof ContemplatedOperationNotFoundError ||
    error instanceof SuggestionNotFoundError
  );
}

export async function operationSubject(
  context: ChatToolContext,
): Promise<{ ok: true; operation: OperationSubject } | { ok: false; error: string }> {
  try {
    const operation = await load(context.subject);
    return operation ? { ok: true, operation } : { ok: false, error: NOT_AN_OPERATION };
  } catch (error) {
    if (isOperationNotFound(error)) return { ok: false, error: OPERATION_GONE };
    throw error;
  }
}

export type SubjectReading =
  | {
      status: "ok";
      reading: OperationReading;
      // Only a held operation has these.
      held: { unrealizedPnl: Centavos | null; atEntry: EntryPayoff } | null;
    }
  | { status: OperationReadingFailure };

export async function readSubject(
  operation: OperationSubject,
  typed: readonly ToolPrice[],
  at?: Instant,
): Promise<SubjectReading> {
  if (operation.kind === "held_operation") {
    const result = await readHeldOperationNow({
      operation: operation.held,
      typed,
      ...(at ? { at } : {}),
    });
    if (result.status !== "ok") return result;
    const { reading, unrealizedPnl, atEntry } = result;
    return { status: "ok", reading, held: { unrealizedPnl, atEntry } };
  }
  const result = await readOperationNow({
    underlying: operation.underlying,
    legs: operation.legs,
    typed,
    ...(at ? { at } : {}),
  });
  return result.status === "ok" ? { ...result, held: null } : result;
}
