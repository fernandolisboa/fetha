import { centavosSchema, type Centavos, type RiskProfile } from "@fetha/contracts";

import { parseCentavosInput } from "@/lib/format/parse-money";

import type { PortfolioRef } from "./portfolios-repository";

type PortfolioCapital = Pick<PortfolioRef, "kind" | "startingCashCentavos">;

// docs/adr/0085 "Starting cash": the real portfolio starts from the risk profile's declared capital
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

// docs/adr/0085 "Risk limits": the profile's limits are fractions of capital, so a paper portfolio
// reads them against its own starting cash.
export function riskProfileFor(
  portfolio: PortfolioCapital,
  riskProfile: RiskProfile | null,
): RiskProfile | null {
  if (!riskProfile || portfolio.kind === "real" || portfolio.startingCashCentavos === null) {
    return riskProfile;
  }
  return { ...riskProfile, declaredCapital: centavosSchema.parse(portfolio.startingCashCentavos) };
}

// R$ 1 bilhão: far below Number.MAX_SAFE_INTEGER centavos, and far above any portfolio this app is
// for, so every figure derived from it stays an exact integer.
export const MAX_STARTING_CASH_CENTAVOS = 100_000_000_000;

function parsePositiveCentavos(raw: string): Centavos | null {
  const parsed = centavosSchema.positive().safeParse(parseCentavosInput(raw));
  return parsed.success ? parsed.data : null;
}

export function parseDeclaredCapital(raw: string): Centavos | null {
  return parsePositiveCentavos(raw);
}

// A paper portfolio's starting cash as the user typed it (pt-BR), for both ways one is created.
export function parseStartingCash(raw: string): Centavos | null {
  const cash = parsePositiveCentavos(raw);
  return cash !== null && cash <= MAX_STARTING_CASH_CENTAVOS ? cash : null;
}
