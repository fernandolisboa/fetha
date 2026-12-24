import { sessionDateSchema } from "@fetha/contracts";
import { z } from "zod";

export const effrResponseSchema = z.object({
  refRates: z
    .array(
      z.object({
        effectiveDate: sessionDateSchema,
        type: z.literal("EFFR"),
        percentRate: z.number().min(-5).max(50),
      }),
    )
    .length(1),
});
