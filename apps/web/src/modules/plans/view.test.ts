import { describe, expect, it } from "vitest";

import { movesForView, planViews } from "./view";

describe("movesForView", () => {
  it("maps a stated answer onto the recipe book's own expected move", () => {
    expect(movesForView("up")).toEqual(["up"]);
    expect(movesForView("down")).toEqual(["down"]);
    expect(movesForView("sideways")).toEqual(["sideways"]);
    expect(movesForView("big_move")).toEqual(["big_move"]);
  });

  it("admits sideways and big_move recipes for 'não sei'", () => {
    expect(movesForView("unsure")).toEqual(["sideways", "big_move"]);
  });

  it("covers exactly the five answers the asset page asks, in order", () => {
    expect(planViews).toEqual(["up", "down", "sideways", "big_move", "unsure"]);
  });
});
