import { describe, expect, it } from "vitest";

import { boundedIndexes } from "./bounded-table";

describe("boundedIndexes", () => {
  it("keeps the first rows and every pinned one", () => {
    expect(boundedIndexes([false, false, false, false, true], 2)).toEqual([0, 1, 4]);
  });

  it("keeps everything when the rows fit", () => {
    expect(boundedIndexes([false, false], 10)).toEqual([0, 1]);
  });

  it("does not repeat a pinned row among the first ones", () => {
    expect(boundedIndexes([true, false, false], 2)).toEqual([0, 1]);
  });
});
