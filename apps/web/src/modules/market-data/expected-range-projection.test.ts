import { describe, expect, it } from "vitest";

import { aheadSessions, expectedRange, sessionOf } from "./expected-range.fixtures";
import { expectedRangeProjection } from "./expected-range-projection";

const last = sessionOf("2026-12-22");

describe("expectedRangeProjection", () => {
  it("draws narrow solid and wide dashed from the last close through the engine's points", () => {
    const projection = expectedRangeProjection(expectedRange(), aheadSessions, last);

    expect(projection?.ahead).toEqual(aheadSessions);
    expect(projection?.lines.map((line) => [line.id, line.dashed])).toEqual([
      ["expected-range-1-low", false],
      ["expected-range-1-high", false],
      ["expected-range-2-low", true],
      ["expected-range-2-high", true],
    ]);
    expect(projection?.lines[0]?.points).toEqual([
      { session: last, price: "38" },
      { session: aheadSessions[4], price: "36.5" },
      { session: aheadSessions[9], price: "35.9" },
      { session: aheadSessions[19], price: "34.9" },
    ]);
  });

  it.each([
    ["no range was read", null, aheadSessions, last],
    [
      "there is no volatility to draw",
      expectedRange({ volatility: null, horizons: [] }),
      aheadSessions,
      last,
    ],
    ["the calendar stops short", expectedRange(), [], last],
    [
      "the last candle is another session's",
      expectedRange(),
      aheadSessions,
      sessionOf("2026-12-23"),
    ],
    ["there is no candle", expectedRange(), aheadSessions, undefined],
  ])("draws nothing when %s", (_name, range, ahead, lastDrawn) => {
    expect(expectedRangeProjection(range, ahead, lastDrawn)).toBeNull();
  });
});
