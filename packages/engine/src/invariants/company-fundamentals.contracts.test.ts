import { describe, expectTypeOf, it } from "vitest";
import type {
  CompanyFundamentals as StoredCompanyFundamentals,
  CompanyFundamentalsFlag as StoredFlag,
  CompanyFundamentalsStatus as StoredStatus,
  CompanySector as StoredSector,
  StatementBasis as StoredBasis,
  StatementForm as StoredForm,
} from "@fetha/contracts";
import type {
  CompanyFundamentals,
  CompanyFundamentalsFlag,
  CompanyFundamentalsStatus,
  CompanySector,
  StatementBasis,
  StatementForm,
} from "../api";

// The contracts mirror of a persisted company reading (ADR-0013's "persisted engine artifacts get
// a contracts-side parsing envelope"): the engine imports contracts as types only, so the two
// shapes are pinned at compile time, both ways, here.
describe("the contracts mirror of CompanyFundamentals", () => {
  it("matches the engine's vocabularies exactly", () => {
    expectTypeOf<StoredSector>().toEqualTypeOf<CompanySector>();
    expectTypeOf<StoredForm>().toEqualTypeOf<StatementForm>();
    expectTypeOf<StoredBasis>().toEqualTypeOf<StatementBasis>();
    expectTypeOf<StoredStatus>().toEqualTypeOf<CompanyFundamentalsStatus>();
    expectTypeOf<StoredFlag>().toEqualTypeOf<CompanyFundamentalsFlag>();
  });

  it("matches the engine's CompanyFundamentals shape exactly", () => {
    expectTypeOf<StoredCompanyFundamentals>().toEqualTypeOf<CompanyFundamentals>();
  });
});
