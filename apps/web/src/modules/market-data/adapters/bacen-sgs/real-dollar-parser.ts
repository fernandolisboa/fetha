import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import Decimal from "decimal.js";

import { toIsoDate } from "./parser";
import { sgsResponseSchema } from "./schema";

export interface RealDollarIndexPoint {
  month: SessionDate;
  value: DecimalString;
}

export class RealDollarIndexParseError extends Error {
  constructor(reason: string) {
    super(`SGS returned an unusable real dollar index: ${reason}`);
    this.name = "RealDollarIndexParseError";
  }
}

// Every message here is fixed text: it reaches the nightly report, which must never carry
// provider text (#289).
export function parseRealDollarIndex(body: unknown): RealDollarIndexPoint[] {
  const parsed = sgsResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new RealDollarIndexParseError("unexpected shape");
  }
  if (parsed.data.length === 0) {
    throw new RealDollarIndexParseError("no point");
  }
  return parsed.data.map(({ data, valor }) => {
    const month = sessionDateSchema.safeParse(toIsoDate(data));
    if (!month.success || !month.data.endsWith("-01")) {
      throw new RealDollarIndexParseError("a date is not the first day of a month");
    }
    const value = decimalStringSchema.safeParse(valor);
    if (!value.success || !new Decimal(value.data).greaterThan(0)) {
      throw new RealDollarIndexParseError("a value is not a positive number");
    }
    return { month: month.data, value: value.data };
  });
}
