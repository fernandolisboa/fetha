import { describe, expect, it } from "vitest";

import { forexRecordRows } from "./forex-record-model";
import type { ForexIdeaRecordRow } from "./forex-ideas-repository";

function row(overrides: Partial<ForexIdeaRecordRow> = {}): ForexIdeaRecordRow {
  return {
    strategyId: "fx-trend-sma-50-200",
    currency: "USD",
    scored: 10,
    closedByReason: { target: 3, stop: 4, condition: 1, time: 1, stop_out: 1 },
    notFilled: 2,
    unscorable: 1,
    pnlMinorSum: 15_000,
    pnlMinorAverage: 1_500,
    ...overrides,
  };
}

describe("forexRecordRows", () => {
  it("names the strategy from the catalog and formats the summed and average pnl", () => {
    const [model] = forexRecordRows([row()]);
    expect(model?.strategyName).toBe("Tendência: cruzamento de médias 50/200");
    expect(model?.pnlSum).toBe("US$ 150,00");
    expect(model?.pnlAverage).toBe("US$ 15,00");
  });

  it("orders the reason counts as target, stop, exit rule, time, stop-out", () => {
    const [model] = forexRecordRows([row()]);
    expect(model?.byReason.map((entry) => entry.count)).toEqual([3, 4, 1, 1, 1]);
  });

  it("reads a reason with no closes as zero rather than omitting it", () => {
    const [model] = forexRecordRows([row({ closedByReason: {} })]);
    expect(model?.byReason.map((entry) => entry.count)).toEqual([0, 0, 0, 0, 0]);
  });

  it("shows no average when the repository reports none", () => {
    const [model] = forexRecordRows([row({ pnlMinorAverage: null })]);
    expect(model?.pnlAverage).toBeNull();
  });

  it("falls back to the raw strategyId for an id the catalog no longer has", () => {
    const [model] = forexRecordRows([row({ strategyId: "retired-strategy" })]);
    expect(model?.strategyName).toBe("retired-strategy");
  });

  it("filters to one strategy when asked", () => {
    const rows = [row(), row({ strategyId: "fx-donchian-20-10" })];
    expect(forexRecordRows(rows, "fx-donchian-20-10")).toHaveLength(1);
  });

  it("keeps every row when no strategy filter is given", () => {
    const rows = [row(), row({ strategyId: "fx-donchian-20-10" })];
    expect(forexRecordRows(rows)).toHaveLength(2);
  });

  it("skips a row whose currency the schema no longer accepts instead of casting it", () => {
    const rows = [row(), row({ currency: "not-a-currency" })];
    expect(forexRecordRows(rows)).toHaveLength(1);
  });
});
