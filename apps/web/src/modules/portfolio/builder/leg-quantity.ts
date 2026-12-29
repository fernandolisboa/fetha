import type { ContemplatedLeg } from "@fetha/contracts";

import { quantityInputSchema } from "@/lib/format/parse-integer";

import type { BuilderLeg } from "./types";

export function isQuantityDraftInvalid(builderLeg: BuilderLeg): boolean {
  return (
    builderLeg.quantityDraft !== undefined &&
    !quantityInputSchema.safeParse(builderLeg.quantityDraft).success
  );
}

export function withQuantityDraft(legs: BuilderLeg[], index: number, raw: string): BuilderLeg[] {
  const parsed = quantityInputSchema.safeParse(raw);
  return legs.map((builderLeg, position) =>
    position === index && builderLeg.leg
      ? {
          ...builderLeg,
          quantityDraft: raw,
          leg: parsed.success ? { ...builderLeg.leg, quantity: parsed.data } : builderLeg.leg,
        }
      : builderLeg,
  );
}

export function readyToPrice(legs: BuilderLeg[]): ContemplatedLeg[] | null {
  const result: ContemplatedLeg[] = [];
  for (const builderLeg of legs) {
    if (!builderLeg.leg || isQuantityDraftInvalid(builderLeg)) return null;
    result.push(builderLeg.leg);
  }
  return result;
}
