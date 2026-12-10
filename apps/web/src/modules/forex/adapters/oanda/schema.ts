import { z } from "zod";
import { positiveDecimalSchema } from "@fetha/contracts";

import { forexWeekdays } from "../../forex-types";

const priceSchema = z.object({
  o: positiveDecimalSchema,
  h: positiveDecimalSchema,
  l: positiveDecimalSchema,
  c: positiveDecimalSchema,
});

export const oandaErrorSchema = z.object({ errorMessage: z.string() });

export const oandaAccountsSchema = z.object({
  accounts: z.array(z.object({ id: z.string().regex(/^[0-9A-Za-z-]{1,64}$/) })),
});

export const oandaCandlesSchema = z.object({
  instrument: z.string(),
  granularity: z.literal("H1"),
  candles: z.array(
    z.object({
      complete: z.boolean(),
      volume: z.int().nonnegative(),
      time: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00(\.0+)?Z$/),
      mid: priceSchema,
      bid: priceSchema,
      ask: priceSchema,
    }),
  ),
});

const signedDecimalSchema = z.string().regex(/^-?(0|[1-9]\d*)(\.\d+)?$/);

export const oandaInstrumentsSchema = z.object({
  instruments: z.array(
    z.object({
      name: z.string().regex(/^[A-Z]{3}_[A-Z]{3}$/),
      type: z.string(),
      pipLocation: z.int().min(-10).max(10),
      displayPrecision: z.int().min(0).max(10),
      minimumTradeSize: positiveDecimalSchema,
      marginRate: positiveDecimalSchema,
      financing: z
        .object({
          longRate: signedDecimalSchema,
          shortRate: signedDecimalSchema,
          financingDaysOfWeek: z.array(
            z.object({ dayOfWeek: z.enum(forexWeekdays), daysCharged: z.int().nonnegative() }),
          ),
        })
        .optional(),
    }),
  ),
});
