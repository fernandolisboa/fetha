import { decimalStringSchema } from "@fetha/contracts";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { catalog } from "./catalog";
import { matchStructure, type MatchableLeg } from "./structure-match";

const structures = catalog.map((entry) => entry.structure);

function legsOf(structure: (typeof structures)[number], unit: number): MatchableLeg[] {
  return structure.legs.map((template) => ({
    role: template.role,
    side: template.side,
    quantity: template.ratio * unit,
    strike:
      template.role === "stock"
        ? null
        : decimalStringSchema.parse(String(20 + template.strikeRank)),
    expiry: template.role === "stock" ? null : "2027-01-15",
  }));
}

describe("matchStructure", () => {
  it.each(structures.map((structure) => [structure.id, structure] as const))(
    "recognises %s in any leg order and returns the template's order",
    (id, structure) => {
      const match = matchStructure(structures, legsOf(structure, 100).reverse());

      expect(match?.structure.id).toBe(id);
      expect(match?.legs.map((leg) => [leg.role, leg.side])).toEqual(
        structure.legs.map((leg) => [leg.role, leg.side]),
      );
    },
  );

  it("matches any catalog structure at any positive lot size", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...structures),
        fc.integer({ min: 1, max: 10_000 }),
        (structure, unit) => {
          expect(matchStructure(structures, legsOf(structure, unit))?.structure.id).toBe(
            structure.id,
          );
        },
      ),
    );
  });

  it("answers at once for a leg count no catalog structure has", () => {
    const [leg] = structures.flatMap((structure) => legsOf(structure, 100));
    if (!leg) throw new Error("catalog fixture missing");
    const many = Array.from({ length: 10 }, () => ({ ...leg }));
    const started = performance.now();

    expect(matchStructure(structures, many)).toBeNull();
    expect(performance.now() - started).toBeLessThan(200);
  });

  const spread = structures.find((structure) => structure.id === "bull-call-spread");
  if (!spread) throw new Error("catalog fixture missing");

  it("refuses quantities off the template ratio", () => {
    const [first, second] = legsOf(spread, 100);
    if (!first || !second) throw new Error("two legs expected");
    expect(matchStructure(structures, [first, { ...second, quantity: 200 }])).toBeNull();
  });

  it("refuses two expiries", () => {
    const [first, second] = legsOf(spread, 100);
    if (!first || !second) throw new Error("two legs expected");
    expect(matchStructure(structures, [first, { ...second, expiry: "2027-02-19" }])).toBeNull();
  });

  it("refuses strikes that do not increase with the rank", () => {
    const [first, second] = legsOf(spread, 100);
    if (!first || !second) throw new Error("two legs expected");
    expect(matchStructure(structures, [first, { ...second, strike: first.strike }])).toBeNull();
  });
});
