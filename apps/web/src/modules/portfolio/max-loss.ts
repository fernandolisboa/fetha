import type { Centavos } from "@fetha/contracts";

import { formatBRL } from "@/lib/format/brl";

import { t } from "./strings";

export function maxLossFigure(value: Centavos | "unbounded"): { text: string; color?: string } {
  return value === "unbounded"
    ? { text: t.builder.statBlocks.unboundedLoss, color: "var(--danger)" }
    : { text: formatBRL(value) };
}
