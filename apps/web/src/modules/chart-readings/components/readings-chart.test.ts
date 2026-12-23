import { sessionDateSchema, tickerSchema } from "@fetha/contracts";
import type { Candle, ChartReadings } from "@fetha/engine";
import { describe, expect, it, vi } from "vitest";

import type { GroupedCandleDrawing } from "../drawing-groups";
import { ReadingsChart } from "./readings-chart";

const { aheadSessions, expectedRange } = await vi.importActual<
  typeof import("@/modules/market-data/expected-range.fixtures")
>("@/modules/market-data/expected-range.fixtures");

const session = sessionDateSchema.parse("2026-12-22");
const candles = [{ session, close: "38.00" }] as unknown as Candle[];
const readings = {
  session,
  levels: [{ price: "36", firstTurn: session, role: "support" }],
  breakout: null,
  retracement: null,
  figures: [],
} as unknown as ChartReadings;

function drawn(props: Partial<Parameters<typeof ReadingsChart>[0]>) {
  const element = ReadingsChart({
    ticker: tickerSchema.parse("PETR4"),
    form: "adjusted",
    candles,
    readings: null,
    expectedRange: null,
    ahead: aheadSessions,
    ...props,
  });
  const { drawings, ahead } = element.props as {
    drawings: GroupedCandleDrawing[];
    ahead?: string[];
  };
  return { groups: [...new Set(drawings.map((drawing) => drawing.group))], ahead };
}

describe("ReadingsChart", () => {
  it("draws the expected range with no reading", () => {
    expect(drawn({ expectedRange: expectedRange() })).toEqual({
      groups: ["expected_range"],
      ahead: aheadSessions,
    });
  });

  it("draws the readings with no expected range", () => {
    expect(drawn({ readings })).toEqual({ groups: ["levels"], ahead: undefined });
  });

  it("draws both, the range last", () => {
    expect(drawn({ readings, expectedRange: expectedRange() }).groups).toEqual([
      "levels",
      "expected_range",
    ]);
  });

  it("draws no range on the nominal price", () => {
    expect(drawn({ form: "nominal", expectedRange: expectedRange() })).toEqual({
      groups: [],
      ahead: undefined,
    });
  });
});
