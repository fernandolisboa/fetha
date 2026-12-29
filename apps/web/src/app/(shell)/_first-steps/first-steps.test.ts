import { describe, expect, it } from "vitest";

import { firstSteps, type FirstStepsInput } from "./first-steps";

const fresh: FirstStepsInput = {
  dismissed: false,
  capitalDeclared: false,
  firstTicker: null,
  assetTourDismissed: false,
  openSuggestionId: null,
  tested: false,
};

const hrefOf = (input: FirstStepsInput, id: string) =>
  firstSteps(input)
    ?.flatMap((step) => ("href" in step ? [step] : []))
    .find((step) => step.id === id)?.href;

describe("firstSteps", () => {
  it("lists the four steps in order for a new account, the first one emphasized", () => {
    expect(firstSteps(fresh)?.map(({ id, done, current }) => [id, done, current])).toEqual([
      ["capital", false, true],
      ["asset", false, false],
      ["reading", false, false],
      ["suggestion", false, false],
    ]);
  });

  it("emphasizes the first pending step, even after later ones are done", () => {
    const steps = firstSteps({ ...fresh, capitalDeclared: true, assetTourDismissed: true });
    expect(steps?.filter((step) => step.done).map((step) => step.id)).toEqual([
      "capital",
      "reading",
    ]);
    expect(steps?.filter((step) => step.current).map((step) => step.id)).toEqual(["asset"]);
  });

  it("is gone once dismissed", () => {
    expect(firstSteps({ ...fresh, dismissed: true })).toBeNull();
  });

  it("is gone once every step is done", () => {
    expect(
      firstSteps({
        ...fresh,
        capitalDeclared: true,
        firstTicker: "VALE3",
        assetTourDismissed: true,
        tested: true,
      }),
    ).toBeNull();
  });

  it("points the reading step at the first watchlist asset, PETR4 when there is none", () => {
    expect(hrefOf(fresh, "reading")).toBe("/ativos/PETR4");
    expect(hrefOf({ ...fresh, firstTicker: "VALE3" }, "reading")).toBe("/ativos/VALE3");
  });

  it("says whether there is a suggestion to try", () => {
    const flag = (openSuggestionId: string | null) =>
      firstSteps({ ...fresh, openSuggestionId })?.flatMap((step) =>
        step.id === "suggestion" ? [step.hasSuggestion] : [],
      );
    expect(flag(null)).toEqual([false]);
    expect(flag("s-1")).toEqual([true]);
  });

  it("points the last step at the first open suggestion, the radar when there is none", () => {
    expect(hrefOf(fresh, "suggestion")).toBe("/?aba=radar");
    expect(hrefOf({ ...fresh, openSuggestionId: "s-1" }, "suggestion")).toBe("/sugestoes/s-1");
  });
});
