import { describe, expect, it } from "vitest";

import { planChange } from "./plan-change";

const shown = { session: "2026-12-28", fingerprint: "a" };
const ok = { status: "ok", ...shown } as const;
const refused = { status: "error", error: "does_not_fit" } as const;

describe("planChange", () => {
  it("is nothing when the latest plan is the one on screen", () => {
    expect(planChange(shown, ok)).toBeNull();
  });

  it("names the newer close when the latest plan was priced at a later session", () => {
    expect(planChange(shown, { ...ok, session: "2026-12-29" })).toEqual({
      kind: "new_close",
      session: "2026-12-29",
    });
  });

  it("names the newer close when the server refuses at a later session", () => {
    expect(planChange(shown, { ...refused, session: "2026-12-29" })).toEqual({
      kind: "new_close",
      session: "2026-12-29",
    });
    expect(
      planChange(shown, { status: "error", error: "plan_changed", session: "2026-12-29" }),
    ).toEqual({ kind: "new_close", session: "2026-12-29" });
  });

  it("says the plan changed when the same close now gives another plan", () => {
    expect(planChange(shown, { ...ok, fingerprint: "b" })).toEqual({ kind: "changed" });
  });

  it("says the plan changed when a save finds another plan at the same close", () => {
    expect(
      planChange(shown, { status: "error", error: "plan_changed", session: shown.session }),
    ).toEqual({ kind: "changed" });
  });

  it("says the plan changed, not that there is a newer close, for an earlier session", () => {
    expect(planChange(shown, { ...ok, session: "2026-12-23" })).toEqual({ kind: "changed" });
  });

  it("is nothing for any other refusal at the same session or without one", () => {
    expect(planChange(shown, { ...refused, session: shown.session })).toBeNull();
    expect(planChange(shown, refused)).toBeNull();
    expect(planChange(shown, { ...refused, session: "2026-12-23" })).toBeNull();
  });
});
