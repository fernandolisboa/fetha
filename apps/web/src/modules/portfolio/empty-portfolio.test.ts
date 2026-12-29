import { describe, expect, it } from "vitest";

import { isEmptyPortfolio } from "./empty-portfolio";
import type { PortfolioReadModel } from "./portfolio-service";

function model(overrides: Partial<Record<"fills" | "operations" | "distributions", unknown[]>>) {
  return {
    fills: [],
    operations: [],
    distributions: [],
    ...overrides,
  } as unknown as PortfolioReadModel;
}

describe("isEmptyPortfolio", () => {
  it("is empty with no fills, operations or distributions", () => {
    expect(isEmptyPortfolio(model({}))).toBe(true);
  });

  it.each(["fills", "operations", "distributions"] as const)("is not empty with %s", (key) => {
    expect(isEmptyPortfolio(model({ [key]: [{}] }))).toBe(false);
  });
});
