import type { AnalysisFact } from "@fetha/contracts";
import { z } from "zod";

import { chatToolNames, type ChatToolName } from "./types";

// What one successful tool call put in front of the model, as stored for replay.
export interface StoredRead {
  tool: ChatToolName;
  ticker: string;
  facts: AnalysisFact;
}

// No length caps, unlike `analysisFactSchema`: a stored fact was already shown to the model, and
// refusing to read a long one back would silently drop it from the replay.
const storedFactSchema: z.ZodType<AnalysisFact> = z.lazy(() =>
  z.union([
    z.string(),
    z.null(),
    z.array(storedFactSchema),
    z.record(z.string(), storedFactSchema),
  ]),
);

const storedReadSchema = z.strictObject({
  tool: z.enum(chatToolNames),
  ticker: z.string(),
  facts: storedFactSchema,
});

export function parseStoredReads(value: unknown): StoredRead[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = storedReadSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
