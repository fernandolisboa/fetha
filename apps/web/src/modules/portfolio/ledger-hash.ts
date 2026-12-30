import { createHash } from "node:crypto";

import type { FillRecord } from "./portfolio-repository";

export function hashedFillFields(fill: FillRecord) {
  return [fill.id, fill.quantity, fill.price, fill.costsCentavos, fill.session] as const;
}

export function ledgerHash(
  head: readonly unknown[],
  rows: readonly (readonly unknown[])[],
): string {
  const sorted = [...rows].sort(([a], [b]) => String(a).localeCompare(String(b)));
  return createHash("sha256")
    .update(JSON.stringify([...head, sorted]))
    .digest("hex");
}
