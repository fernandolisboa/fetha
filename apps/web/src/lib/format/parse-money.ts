import type { Centavos } from "@fetha/contracts";

import { parsePtBrDecimal } from "./parse-decimal";

// Only ADR-0001's "never a JavaScript number for money" shape is accepted.
export function parseCentavosInput(raw: string): Centavos | null {
  const amount = raw.trim().replace(/^R\$\s?/, "");
  const decimal = parsePtBrDecimal(amount, 2)?.times(100);
  if (!decimal?.isInteger() || decimal.greaterThan(Number.MAX_SAFE_INTEGER)) {
    return null;
  }
  return decimal.toNumber() as Centavos;
}
