import { Decimal } from "decimal.js";
import type { DecimalString, LegTemplate, Structure } from "@fetha/contracts";

export interface MatchableLeg {
  role: LegTemplate["role"];
  side: LegTemplate["side"];
  quantity: number;
  // Null for a stock leg.
  strike: DecimalString | null;
  expiry: string | null;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest]),
  );
}

// The same rules the operation builder validates its legs with: the template's roles and sides,
// quantities in its ratios, one expiry, and strikes strictly increasing with the strike rank.
function instantiates(structure: Structure, legs: readonly MatchableLeg[]): boolean {
  const units = new Set<number>();
  const expiries = new Set<string>();
  const strikes = new Map<number, Decimal>();
  for (const [index, template] of structure.legs.entries()) {
    const leg = legs[index];
    if (!leg || leg.role !== template.role || leg.side !== template.side) return false;
    if (leg.quantity % template.ratio !== 0) return false;
    units.add(leg.quantity / template.ratio);
    if (template.role === "stock") continue;
    if (leg.strike === null || leg.expiry === null) return false;
    expiries.add(leg.expiry);
    const strike = new Decimal(leg.strike);
    if (strikes.get(template.strikeRank)?.equals(strike) === false) return false;
    strikes.set(template.strikeRank, strike);
  }
  if (units.size !== 1 || expiries.size > 1) return false;
  const ranked = [...strikes].sort(([a], [b]) => a - b).map(([, strike]) => strike);
  return ranked.every((strike, index) => index === 0 || strike.greaterThan(ranked[index - 1] ?? 0));
}

// The catalog structure these legs form, with the legs in its template's order, or null.
export function matchStructure<Leg extends MatchableLeg>(
  structures: readonly Structure[],
  legs: readonly Leg[],
): { structure: Structure; legs: Leg[] } | null {
  // Permutations grow with the factorial of the legs, and a held operation may have any number.
  if (!structures.some((structure) => structure.legs.length === legs.length)) return null;
  const orders = permutations(legs);
  for (const structure of structures) {
    if (structure.legs.length !== legs.length) continue;
    const ordered = orders.find((order) => instantiates(structure, order));
    if (ordered) return { structure, legs: ordered };
  }
  return null;
}
