import { describe, expect, it } from "vitest";

import { mergeFreshIds } from "./fresh-ideas-run";

describe("mergeFreshIds", () => {
  it("starts a run with its own ideas step's fresh ids", () => {
    const run = mergeFreshIds(null, 1, ["a", "b"]);
    expect(run).toEqual({ startedAt: 1, ids: ["a", "b"] });
  });

  it("keeps a run's own fresh ids once a later ideas step no longer marks them new", () => {
    const first = mergeFreshIds(null, 1, ["a", "b"]);
    // Same click (startedAt 1), quota-loop retry's own ideas step: "a" and "b" are no longer new,
    // only "c" is.
    const second = mergeFreshIds(first, 1, ["c"]);
    expect(second).toEqual({ startedAt: 1, ids: ["a", "b", "c"] });
  });

  it("does not duplicate an id a later pass still reports as new", () => {
    const first = mergeFreshIds(null, 1, ["a"]);
    const second = mergeFreshIds(first, 1, ["a", "b"]);
    expect(second).toEqual({ startedAt: 1, ids: ["a", "b"] });
  });

  it("starts over once a new user-started click begins", () => {
    const first = mergeFreshIds(null, 1, ["a", "b"]);
    const next = mergeFreshIds(first, 2, ["c"]);
    expect(next).toEqual({ startedAt: 2, ids: ["c"] });
  });
});
