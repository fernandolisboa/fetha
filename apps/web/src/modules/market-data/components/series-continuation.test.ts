import { describe, expect, it } from "vitest";

import { continuesSeries } from "./series-continuation";

const drawn = ["a:1", "b:2", "c:3"];

describe("continuesSeries", () => {
  it.each([
    ["the same points in a new array", ["a:1", "b:2", "c:3"]],
    ["a point gained at the end", ["a:1", "b:2", "c:3", "d:4"]],
    ["a point gained at the end and the oldest dropped", ["b:2", "c:3", "d:4"]],
  ])("continues with %s", (_, next) => {
    expect(continuesSeries(drawn, next)).toBe(true);
  });

  it.each([
    ["a rescaled history", ["a:2", "b:4", "c:6"]],
    ["one changed point", ["a:1", "b:9", "c:3", "d:4"]],
    ["no overlap", ["d:4", "e:5"]],
    ["older points gained at the start", ["z:0", "a:1", "b:2", "c:3"]],
    ["a point lost at the end", ["a:1", "b:2"]],
    ["nothing", []],
  ])("does not continue with %s", (_, next) => {
    expect(continuesSeries(drawn, next)).toBe(false);
  });

  it("does not continue an empty series", () => {
    expect(continuesSeries([], drawn)).toBe(false);
  });
});
