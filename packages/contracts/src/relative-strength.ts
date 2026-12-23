import { z } from "zod";

import { decimalStringSchema, sessionDateSchema, tickerSchema } from "./scalars";

export const relativeStrengthGroupSchema = z.enum(["strongest", "middle", "weakest"]);
export const relativeStrengthExclusionSchema = z.enum([
  "no_recent_price",
  "short_history",
  "thin_trading",
  "price_jump",
]);

// The engine's `RelativeStrength` as the night stores it in `jsonb` (ADR-0103), the parts read
// back. `z.object` drops a key a newer engine added rather than rejecting the row.
export const relativeStrengthReadingSchema = z.object({
  session: sessionDateSchema,
  from: sessionDateSchema.nullable(),
  to: sessionDateSchema.nullable(),
  ranked: z.array(
    z.object({
      ticker: tickerSchema,
      momentum: decimalStringSchema,
      rank: z.int().positive(),
      group: relativeStrengthGroupSchema.nullable(),
    }),
  ),
  excluded: z.array(z.object({ ticker: tickerSchema, reason: relativeStrengthExclusionSchema })),
  median: decimalStringSchema.nullable(),
});
export type RelativeStrengthReading = z.infer<typeof relativeStrengthReadingSchema>;
