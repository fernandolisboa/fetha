import { centavosSchema, type RiskProfile } from "@fetha/contracts";

import type { PortfolioRef } from "./portfolios-repository";

type PortfolioCapital = Pick<PortfolioRef, "kind" | "startingCashCentavos">;

// docs/adr/0083 item 5: the real portfolio starts from the risk profile's declared capital
// (ADR-0021 item 3, unchanged); a paper portfolio from its own starting cash.
export function startingCashFor(
  portfolio: PortfolioCapital,
  riskProfile: RiskProfile | null,
): number {
  if (portfolio.kind === "paper") {
    return portfolio.startingCashCentavos ?? 0;
  }
  return riskProfile?.declaredCapital ?? 0;
}

// docs/adr/0083 item 4: the profile's limits are fractions of capital, so a paper portfolio reads
// them against its own starting cash.
export function riskProfileFor(
  portfolio: PortfolioCapital,
  riskProfile: RiskProfile | null,
): RiskProfile | null {
  if (!riskProfile || portfolio.kind === "real" || portfolio.startingCashCentavos === null) {
    return riskProfile;
  }
  return { ...riskProfile, declaredCapital: centavosSchema.parse(portfolio.startingCashCentavos) };
}
