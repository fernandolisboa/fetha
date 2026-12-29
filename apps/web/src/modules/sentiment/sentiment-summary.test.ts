import { describe, expect, it } from "vitest";

import { toneCounts } from "./sentiment-summary";

describe("toneCounts", () => {
  it("counts each tone", () => {
    expect(toneCounts(["positive", "negative", "positive"])).toEqual({
      positive: 2,
      neutral: 0,
      negative: 1,
    });
  });
});
