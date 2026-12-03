import { forexPairSchema, type ForexPair } from "./forex-types";

// Accepts "EUR/USD", "eur usd" or "EURUSD"; repeats collapse.
export function normalizePairs(raw: readonly string[]): ForexPair[] | null {
  const pairs: ForexPair[] = [];
  for (const entry of raw) {
    const parsed = forexPairSchema.safeParse(entry.toUpperCase().replace(/[^A-Z]/g, ""));
    if (!parsed.success) return null;
    if (!pairs.includes(parsed.data)) pairs.push(parsed.data);
  }
  return pairs;
}
