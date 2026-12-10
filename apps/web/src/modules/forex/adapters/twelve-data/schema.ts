import { z } from "zod";
import { positiveDecimalSchema } from "@fetha/contracts";

export const twelveDataErrorSchema = z.object({
  code: z.number(),
  message: z.string(),
  status: z.literal("error"),
});

export const twelveDataTimeSeriesSchema = z.object({
  meta: z.object({ symbol: z.string(), interval: z.literal("1h") }),
  values: z.array(
    z.object({
      datetime: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:00:00$/),
      open: positiveDecimalSchema,
      high: positiveDecimalSchema,
      low: positiveDecimalSchema,
      close: positiveDecimalSchema,
    }),
  ),
  status: z.literal("ok"),
});
export type TwelveDataTimeSeries = z.infer<typeof twelveDataTimeSeriesSchema>;

export const twelveDataApiUsageSchema = z.object({
  current_usage: z.number(),
  plan_limit: z.number(),
});
