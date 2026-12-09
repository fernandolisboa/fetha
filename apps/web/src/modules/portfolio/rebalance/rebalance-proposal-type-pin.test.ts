import { describe, expectTypeOf, it } from "vitest";
import type { StoredRebalanceProposal } from "@fetha/contracts";
import type { RebalanceProposal } from "@fetha/engine";

// ADR-0013 addendum "persisted engine artifacts", as `backtest-run-type-pin.test.ts`: contracts'
// `storedRebalanceProposalSchema` mirrors the engine's `RebalanceProposal` by value, and
// `apps/web` is the one place both are visible, so a field added, removed or retyped on either
// side fails typecheck here instead of as an unreadable stored proposal.
//
// `provenance` is checked one way only (engine → contract): the stored envelope reads just
// `engineVersion`, the one provenance field anything shows, and ignores the rest.
type Pinned<T> = Omit<T, "provenance"> & { provenance: unknown };

describe("storedRebalanceProposalSchema mirrors the engine's RebalanceProposal", () => {
  it("type-checks both ways outside provenance (assertion is compile-time only)", () => {
    expectTypeOf<Pinned<StoredRebalanceProposal>>().toExtend<Pinned<RebalanceProposal>>();
    expectTypeOf<Pinned<RebalanceProposal>>().toExtend<Pinned<StoredRebalanceProposal>>();
  });

  it("provenance: an engine value still satisfies the stored shape (one way)", () => {
    expectTypeOf<Pick<RebalanceProposal, "provenance">>().toExtend<
      Pick<StoredRebalanceProposal, "provenance">
    >();
  });
});
