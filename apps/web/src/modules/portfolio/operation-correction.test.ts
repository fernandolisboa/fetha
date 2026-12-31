import { describe, expect, it } from "vitest";
import type { DecimalString, Ticker } from "@fetha/contracts";

import { holdingKey } from "./bookkeeping";
import { ledgerBasis, planCorrection, type CorrectionInput } from "./operation-correction";
import type { SeriesByHolding } from "./operation-plan";
import type { FillRecord, OperationRecord } from "./portfolio-repository";

const STOCK = "PETR4" as Ticker;
const CALL = "PETRA30" as Ticker;
const price = (value: string) => value as DecimalString;

let seq = 0;
function fill(id: string, overrides: Partial<FillRecord> = {}): FillRecord {
  seq += 1;
  return {
    id,
    seq,
    ticker: STOCK,
    assetClass: "stock",
    side: "buy",
    quantity: 100,
    price: price("30.000000"),
    session: "2031-03-03",
    costsCentavos: 0,
    expiry: null,
    source: "manual",
    operationId: "op",
    ...overrides,
  };
}

const buy = fill("buy");
const sell = fill("sell", {
  side: "sell",
  price: price("35.000000"),
  session: "2031-03-05",
});

const closed: OperationRecord = {
  id: "op",
  underlying: STOCK,
  status: "closed",
  expiry: null,
  openedAt: "2031-03-03",
  closedAt: "2031-03-05",
  rolledFromOperationId: null,
};

const series: SeriesByHolding = new Map([
  [
    holdingKey(CALL, "2031-03-21"),
    { underlying: STOCK, right: "call", strike: price("30"), expiry: "2031-03-21" },
  ],
]);

function plan(overrides: Partial<CorrectionInput> = {}) {
  return planCorrection({
    operation: closed,
    fills: [buy, sell],
    edits: [],
    isRollSource: false,
    series,
    corporateActions: new Map(),
    ...overrides,
  });
}

describe("planCorrection", () => {
  it("applies a corrected price and keeps the operation closed", () => {
    const result = plan({ edits: [{ fillId: "buy", price: price("31") }] });
    expect(result).toMatchObject({
      ok: true,
      edited: [{ id: "buy", price: "31", quantity: 100 }],
      undoneIds: [],
      removedIds: [],
      state: { status: "closed", closedAt: "2031-03-05", openedAt: "2031-03-03" },
    });
  });

  it("leaves the operation open when a corrected quantity no longer nets to zero", () => {
    const result = plan({ edits: [{ fillId: "sell", quantity: 60 }] });
    expect(result).toMatchObject({
      ok: true,
      state: { status: "open", closedAt: null, legs: [{ side: "buy", quantity: 40 }] },
    });
  });

  it("refuses when nothing would change, including an edit back to the stored values", () => {
    expect(plan()).toEqual({ ok: false, reason: "no_changes" });
    expect(plan({ edits: [{ fillId: "buy", price: price("30"), quantity: 100 }] })).toEqual({
      ok: false,
      reason: "no_changes",
    });
  });

  it("undoes the settlement of an expired operation, with no edit needed", () => {
    const short = fill("call", {
      ticker: CALL,
      assetClass: "option",
      side: "sell",
      expiry: "2031-03-21",
    });
    const settled = fill("settle", {
      ticker: CALL,
      assetClass: "option",
      price: price("0.000000"),
      session: "2031-03-21",
      expiry: "2031-03-21",
      source: "settlement",
    });
    const operation: OperationRecord = {
      ...closed,
      status: "expired",
      expiry: "2031-03-21",
      closedAt: "2031-03-21",
    };
    expect(plan({ operation, fills: [short, settled] })).toMatchObject({
      ok: true,
      undoneIds: ["settle"],
      state: { status: "open", expiry: "2031-03-21" },
    });
    expect(
      plan({ operation, fills: [short, settled], edits: [{ fillId: "settle", remove: true }] }),
    ).toEqual({ ok: false, reason: "invalid_input" });
  });

  it("takes a backdated fill out but never edits it", () => {
    const backdated = fill("old", { source: "paper_backdated" });
    const fills = [backdated, sell];
    expect(plan({ fills, edits: [{ fillId: "old", price: price("29") }] })).toEqual({
      ok: false,
      reason: "invalid_input",
    });
    expect(plan({ fills, edits: [{ fillId: "old", remove: true }] })).toMatchObject({
      ok: true,
      removedIds: ["old"],
    });
  });

  it("refuses a fill that is not the operation's, or named twice", () => {
    expect(plan({ edits: [{ fillId: "other", remove: true }] })).toEqual({
      ok: false,
      reason: "invalid_input",
    });
    expect(
      plan({
        edits: [
          { fillId: "buy", quantity: 1 },
          { fillId: "buy", quantity: 2 },
        ],
      }),
    ).toEqual({ ok: false, reason: "invalid_input" });
  });

  it("refuses taking every fill out", () => {
    expect(
      plan({
        edits: [
          { fillId: "buy", remove: true },
          { fillId: "sell", remove: true },
        ],
      }),
    ).toEqual({ ok: false, reason: "empty" });
  });

  it("passes a grouping refusal through", () => {
    const unknown = fill("call", {
      ticker: "PETRA99",
      assetClass: "option",
      expiry: "2031-03-21",
    });
    expect(plan({ fills: [buy, unknown], edits: [{ fillId: "buy", quantity: 1 }] })).toEqual({
      ok: false,
      reason: "unknown_series",
    });
  });

  it("keeps a roll source's opening session and refuses reopening it", () => {
    const operation = { ...closed, openedAt: "2031-02-03" };
    expect(
      plan({ operation, isRollSource: true, edits: [{ fillId: "buy", price: price("31") }] }),
    ).toMatchObject({ ok: true, state: { openedAt: "2031-02-03", status: "closed" } });
    expect(plan({ isRollSource: true, edits: [{ fillId: "sell", quantity: 60 }] })).toEqual({
      ok: false,
      reason: "roll_source_open",
    });
    expect(
      plan({
        isRollSource: true,
        edits: [
          { fillId: "buy", quantity: 60 },
          { fillId: "sell", quantity: 60 },
        ],
      }),
    ).toMatchObject({ ok: true, state: { status: "closed" } });
  });
});

describe("ledgerBasis", () => {
  const basis = ledgerBasis(closed, [buy, sell]);

  it("does not depend on the order the fills were read in", () => {
    expect(ledgerBasis(closed, [sell, buy])).toBe(basis);
  });

  it.each([
    ["quantity", { quantity: 101 }],
    ["price", { price: price("30.000001") }],
    ["costs", { costsCentavos: 1 }],
    ["session", { session: "2031-03-04" }],
    ["fill id", { id: "another" }],
  ])("changes with a fill's %s", (_, change) => {
    expect(ledgerBasis(closed, [{ ...buy, ...change }, sell])).not.toBe(basis);
  });

  it("changes with the operation's status and closing session", () => {
    expect(ledgerBasis({ ...closed, status: "expired" }, [buy, sell])).not.toBe(basis);
    expect(ledgerBasis({ ...closed, closedAt: "2031-03-06" }, [buy, sell])).not.toBe(basis);
  });
});

describe("planCorrection of an operation the recorded fills already close (#564)", () => {
  it("takes a confirmation with no edit", () => {
    const soldAll = fill("sold-all", {
      side: "sell",
      quantity: 110,
      price: price("40.000000"),
      session: "2031-03-12",
    });
    const result = plan({
      operation: { ...closed, status: "open", closedAt: null },
      fills: [buy, soldAll],
      corporateActions: new Map([
        [
          STOCK,
          [
            {
              ticker: STOCK,
              exDate: "2031-03-10",
              asOf: "2031-03-13T13:00:00.000Z",
              factor: price("0.90909091"),
            },
          ],
        ],
      ]),
    });
    expect(result).toMatchObject({ ok: true, state: { status: "closed", legs: [] } });
  });
});
