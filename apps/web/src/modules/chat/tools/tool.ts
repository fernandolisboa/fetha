import type { AnalysisFact, ContemplatedLeg } from "@fetha/contracts";

import type { Database } from "@/db/client";
import type { ChatReadSession, ChatToolName } from "../types";

export interface ChatToolContext {
  db: Database;
  now: Date;
}

// Legs the engine priced, when they form a catalog structure the builder can open.
export interface PricedStructure {
  underlying: string;
  structureId: string;
  // The catalog name, shown on the link to the builder.
  name: string;
  legs: ContemplatedLeg[];
}

// The facts are what the model reads and what the figure check trusts (docs/adr/0094 section 5).
// An `error` is read by the model too, but must carry no figure and echo nothing of the input: it
// is a fixed sentence, never built from what the model sent.
export type ChatToolOutcome =
  | {
      ok: true;
      ticker: string;
      facts: AnalysisFact;
      // Each ticker whose market price or figure is in the facts, with that price's session; empty
      // when no market data was read. The first pair stands for the read when the reply names none.
      sessions: ChatReadSession[];
      structure: PricedStructure | null;
    }
  | { ok: false; error: string };

export interface ChatToolDefinition {
  name: ChatToolName;
  description: string;
  inputSchema: Record<string, unknown>;
  // Validates the input itself: what the model sent is untrusted.
  run(context: ChatToolContext, input: unknown): Promise<ChatToolOutcome>;
}
