"use server";

import { revalidatePath } from "next/cache";
import { tickerSchema } from "@fetha/contracts";

import { simulateIntoPaper, type SimulateResult } from "@/modules/portfolio";

import { findSuggestion } from "./suggestions-repository";

// "Simular" on a suggestion card (docs/adr/0085 "Simular"): the suggestion's own stored lot, shared
// reference data read by id, never legs the client sends.
export async function simulateSuggestionAction(
  suggestionId: unknown,
  target: unknown,
): Promise<SimulateResult> {
  if (typeof suggestionId !== "string" || suggestionId.length > 64) {
    return { status: "error", error: "invalid_input" };
  }
  const result = await simulateIntoPaper(target, async (db) => {
    const suggestion = await findSuggestion(db, suggestionId);
    if (!suggestion) return null;
    return {
      underlying: tickerSchema.parse(suggestion.underlying),
      legs: suggestion.legs.map(({ role, side, ticker, quantity }) => ({
        role,
        side,
        ticker,
        quantity,
      })),
    };
  });
  if (result.status === "ok") revalidatePath("/carteira");
  return result;
}
