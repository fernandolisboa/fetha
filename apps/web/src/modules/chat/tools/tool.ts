import type { AnalysisFact, ContemplatedLeg, DecimalString } from "@fetha/contracts";

import type { Database } from "@/db/client";
import type { ChatAssumedPrice, ChatReadSession, ChatSubject, ChatToolName } from "../types";

export interface ChatToolContext {
  db: Database;
  now: Date;
  // As the server read it: the operation tools act on it and take no id from the model.
  subject: ChatSubject;
  // Whether the investor wrote this figure in a question of this conversation since the newest
  // close. A price the model brings from anywhere else is refused (docs/adr/0097 section 4).
  wroteFigure: (price: DecimalString) => boolean;
}

// Legs the engine priced, when they form a catalog structure the builder can open.
export interface PricedStructure {
  underlying: string;
  structureId: string;
  // The catalog name, shown on the link to the builder.
  name: string;
  legs: ContemplatedLeg[];
}

// The facts are what the model reads and what the figure check trusts (docs/adr/0095 section 5).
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
      assumedPrices: ChatAssumedPrice[];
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
