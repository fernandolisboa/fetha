import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { curveRevision } from "./curve-revision";
import type { FillRecord, OperationRecord } from "./portfolio-repository";

const fill: FillRecord = {
  id: "a",
  seq: 1,
  ticker: "PETR4",
  assetClass: "stock",
  side: "buy",
  quantity: 100,
  price: "30.000000" as DecimalString,
  session: "2031-03-03",
  costsCentavos: 0,
  source: "paper",
  expiry: null,
  operationId: "op-1",
};
const other: FillRecord = { ...fill, id: "b", seq: 2 };
const operation = { id: "op-1", status: "open" } as OperationRecord;
function revision(
  startingCashCentavos: number,
  operations: OperationRecord[],
  fills: FillRecord[],
): string {
  return curveRevision({
    portfolio: { startingCashCentavos },
    operations: operations.map((record) => ({ operation: record })),
    fills,
  });
}
const base = () => revision(10_000_000, [operation], [fill, other]);

describe("curveRevision (#555)", () => {
  it.each<[string, Partial<FillRecord>]>([
    ["id", { id: "c" }],
    ["quantity", { quantity: 200 }],
    ["price", { price: "31.000000" as DecimalString }],
    ["costs", { costsCentavos: 150 }],
    ["session", { session: "2031-03-04" }],
    ["operation", { operationId: null }],
    ["series expiry", { expiry: "2031-03-21" }],
  ])("changes when the first fill's %s changes", (_, patch) => {
    expect(revision(10_000_000, [operation], [{ ...fill, ...patch }, other])).not.toBe(base());
  });

  it("changes with an operation's status and the starting cash", () => {
    const closed = { ...operation, status: "closed" as const };
    expect(revision(10_000_000, [closed], [fill, other])).not.toBe(base());
    expect(revision(20_000_000, [operation], [fill, other])).not.toBe(base());
  });

  it("does not depend on the order the rows were read in", () => {
    expect(revision(10_000_000, [operation], [other, fill])).toBe(base());
  });
});
