import { instantSchema } from "@fetha/contracts";
import { engine, type ExchangeRateReading } from "@fetha/engine";

import type { ExchangeRateRow } from "./repositories/exchange-rate-repository";

// The engine's reading of the stored rates published by `at`, or null when it refuses them; the
// page and the chat keep the rate itself in that case.
export async function readExchangeRates(
  rows: readonly ExchangeRateRow[],
  at: Date,
): Promise<ExchangeRateReading | null> {
  try {
    const result = await engine.exchangeRateReading({
      rates: rows.map(({ date, asOf, rate }) => ({
        date,
        asOf: instantSchema.parse(asOf.toISOString()),
        rate,
      })),
      at: instantSchema.parse(at.toISOString()),
    });
    if (result.ok) return result.value;
    console.error("exchangeRateReading failed", { code: result.error.code });
  } catch (error) {
    console.error("exchangeRateReading failed", { error });
  }
  return null;
}
