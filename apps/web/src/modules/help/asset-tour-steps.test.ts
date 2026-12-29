import { describe, expect, it } from "vitest";

import { assetTourSteps } from "./asset-tour-steps";

describe("assetTourSteps", () => {
  it("points the third step at the expectation panel, then at the follow panel on an index", () => {
    const [, , third] = assetTourSteps;

    expect(third?.targets.map((target) => target.selector)).toEqual([
      '[data-tour="asset-expectation"]',
      '[data-tour="asset-next-steps"]',
    ]);
    expect(third?.title).toBe("O que você espera?");
    expect(assetTourSteps).toHaveLength(3);
  });
});
