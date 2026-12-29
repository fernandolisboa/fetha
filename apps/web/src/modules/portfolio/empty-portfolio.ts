import type { PortfolioReadModel } from "./portfolio-service";

export function isEmptyPortfolio(
  model: Pick<PortfolioReadModel, "fills" | "operations" | "distributions">,
): boolean {
  return (
    model.fills.length === 0 && model.operations.length === 0 && model.distributions.length === 0
  );
}
