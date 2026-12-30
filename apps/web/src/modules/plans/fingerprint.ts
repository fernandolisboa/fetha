import type { SessionDate } from "@fetha/contracts";

import type { GeneratedPlan } from "./generate-plan";

// What the plan screen showed and what `savePlanAction` is about to write must be the same plan
// (round 1 review, "save mismatch"): this fingerprints the structure, lot count and legs a
// freshly rebuilt plan resolves to, plus net premium and max loss (round 2 review): a price move
// can leave the structure, lot count and legs untouched while still moving these, and that move
// is exactly what "plan_changed" exists to catch. A limit price itself is still left out — it
// already carries its own tolerance band. The session is in it so that a newer close with the same
// numbers is not saved under a date the user never saw.
export function planFingerprint(plan: GeneratedPlan, session: SessionDate): string {
  const legsPart = plan.legs
    .map(({ leg }) => `${leg.side}:${leg.ticker}:${String(leg.quantity)}`)
    .join("|");
  return [
    session,
    plan.structureId,
    String(plan.lots),
    legsPart,
    String(plan.netPremiumCentavos),
    String(plan.maxLossCentavos),
  ].join("|");
}
