import { describe, expect, it } from "vitest";

import { countUnchecked } from "./unchecked";

describe("countUnchecked (#517)", () => {
  it("is empty when every recipe could be checked", () => {
    expect(countUnchecked([])).toEqual([]);
  });

  it("counts recipe and asset pairs and distinct recipes by reason, most checks first", () => {
    expect(
      countUnchecked([
        { recipeId: "a", reasons: ["missing:iv_rank", "missing:sma"] },
        { recipeId: "b", reasons: ["missing:iv_rank"] },
        { recipeId: "a", reasons: ["missing:iv_rank"] },
        { recipeId: "c", reasons: ["no_candles"] },
      ]),
    ).toEqual([
      { reason: "missing:iv_rank", recipes: 2, checks: 3 },
      { reason: "missing:sma", recipes: 1, checks: 1 },
      { reason: "no_candles", recipes: 1, checks: 1 },
    ]);
  });
});
