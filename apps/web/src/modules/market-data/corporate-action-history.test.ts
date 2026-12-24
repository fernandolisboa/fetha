import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";

import { sharesRatioToFactor } from "./corporate-action-factor";
import { corporateActionHistorySchema } from "./corporate-action-history";
import committed from "./corporate-action-history.json";

const row = {
  ticker: "ABCD3",
  exDate: "2024-05-02",
  sharesBefore: "1",
  sharesAfter: "2",
  event: "split",
  source: "issuer-notice",
};

function accepts(rows: unknown): boolean {
  return corporateActionHistorySchema.safeParse(rows).success;
}

describe("corporate-action-history.json", () => {
  it("parses under the schema, every factor positive and at most 1000", () => {
    const rows = corporateActionHistorySchema.parse(committed);

    expect(rows.length).toBeGreaterThan(0);
    for (const { sharesBefore, sharesAfter } of rows) {
      const factor = new Decimal(sharesRatioToFactor(sharesBefore, sharesAfter));
      expect(factor.gt(0) && factor.lte(1000)).toBe(true);
    }
  });

  it.each([
    ["SBSP3", "2026-04-29", "0.20000000"],
    ["ORVR3", "2026-08-11", "0.25000000"],
    ["AZEV3", "2026-06-26", "20.00000000"],
    ["AXIA3", "2025-12-22", "0.79186728"],
    ["ITUB4", "2025-03-18", "0.90909091"],
    ["VIVT3", "2025-04-15", "0.50000000"],
  ])("holds %s on %s with factor %s", (ticker, exDate, factor) => {
    const found = corporateActionHistorySchema
      .parse(committed)
      .filter((entry) => entry.ticker === ticker && entry.exDate === exDate)
      .map((entry) => sharesRatioToFactor(entry.sharesBefore, entry.sharesAfter));

    expect(found).toEqual([factor]);
  });

  it.each([
    ["TIMS3", "2025-07-03"],
    ["BTAG11", "2025-02-10"],
  ])("has no row for %s on %s, whose price did not rescale", (ticker, exDate) => {
    expect(committed.some((entry) => entry.ticker === ticker && entry.exDate === exDate)).toBe(
      false,
    );
  });
});

describe("corporateActionHistorySchema", () => {
  it("accepts a decimal number of shares and the same ticker on another ex-date", () => {
    expect(
      accepts([
        { ...row, sharesBefore: "100", sharesAfter: "116.378927" },
        { ...row, exDate: "2024-05-03" },
      ]),
    ).toBe(true);
  });

  it.each([
    ["an unknown key", { note: "x" }],
    ["zero shares", { sharesBefore: "0" }],
    ["negative shares", { sharesAfter: "-2" }],
    ["shares as a number", { sharesAfter: 2 }],
    ["an unknown source", { source: "a-blog" }],
    ["an empty event", { event: "" }],
    ["a factor of 1", { sharesBefore: "2", sharesAfter: "2.0" }],
    ["a factor that rounds to 1", { sharesBefore: "1000000000", sharesAfter: "1000000001" }],
    ["a factor that rounds to 0", { sharesBefore: "1", sharesAfter: "1000000000" }],
  ])("refuses %s", (_label, change) => {
    expect(accepts([{ ...row, ...change }])).toBe(false);
  });

  it("refuses two rows for the same ticker and ex-date", () => {
    expect(accepts([row, { ...row, sharesAfter: "3" }])).toBe(false);
  });
});
