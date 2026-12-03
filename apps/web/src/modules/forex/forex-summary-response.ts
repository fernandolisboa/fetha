import { z } from "zod";
import { forexBacktestSummarySchema, instantSchema } from "@fetha/contracts";

import { forexPairSchema, forexSourceSchema } from "./forex-types";
import { forexCatalogIds } from "./strategy-catalog";

// `/api/forex/summaries`'s 200 body, parsed again on the client (CLAUDE.md, "Zod at the edges"):
// the route already validates it server-side, but the client fetch is its own edge.
export const forexSummaryResponseSchema = z.object({
  status: z.literal("ok"),
  recomputed: z.boolean(),
  strategyId: z.enum(forexCatalogIds),
  pair: forexPairSchema,
  source: forexSourceSchema,
  engineVersion: z.string(),
  computedAt: instantSchema,
  summary: forexBacktestSummarySchema,
});
export type ForexSummaryResponse = z.infer<typeof forexSummaryResponseSchema>;
