import { z } from "zod";
import { centavosSchema, leftOpenUnitIntervalSchema } from "./scalars";

export const riskLimits = [
  "maxLossPerOperation",
  "maxExposurePerOperation",
  "maxOpenOperations",
  "maxPremiumBought",
] as const;

// The regex alone accepts any number of decimals, so a stored row would have no size bound (#535).
const limitFractionSchema = leftOpenUnitIntervalSchema.max(12);

export const riskProfileSchema = z.strictObject({
  declaredCapital: centavosSchema.positive(),
  limits: z.strictObject({
    maxLossPerOperation: limitFractionSchema,
    maxExposurePerOperation: limitFractionSchema,
    maxOpenOperations: z.int().min(1),
    maxPremiumBought: limitFractionSchema,
  }),
});
export type RiskProfile = z.infer<typeof riskProfileSchema>;
