import { describe, expect, it } from "vitest";

import { planChange } from "./plan-change";

const shown = { session: "2026-12-28", fingerprint: "a" };

describe("planChange", () => {
  it("is nothing when the latest plan is the one on screen", () => {
    expect(planChange(shown, { ...shown })).toBeNull();
  });

  it("names the newer close when the latest plan was priced at a later session", () => {
    expect(planChange(shown, { session: "2026-12-29", fingerprint: "a" })).toEqual({
      kind: "new_close",
      session: "2026-12-29",
    });
  });

  it("says the plan changed when the same close now gives another plan", () => {
    expect(planChange(shown, { session: "2026-12-28", fingerprint: "b" })).toEqual({
      kind: "changed",
    });
  });

  it("says the plan changed, not that there is a newer close, for an earlier session", () => {
    expect(planChange(shown, { session: "2026-12-23", fingerprint: "a" })).toEqual({
      kind: "changed",
    });
  });
});
