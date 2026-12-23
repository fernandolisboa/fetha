import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { ExpectedRange } from "@fetha/engine";

export interface ExpectedRangeLine {
  id: string;
  dashed: boolean;
  points: { session: SessionDate; price: DecimalString }[];
}

export interface ExpectedRangeProjection {
  lines: ExpectedRangeLine[];
  // Every session the chart's time axis needs after the last close, whether a line is shown or not.
  ahead: SessionDate[];
}

// Only the points the engine gave: the last price and each horizon's two ends.
export function expectedRangeProjection(
  range: ExpectedRange | null,
  ahead: SessionDate[],
  lastDrawn: SessionDate | undefined,
): ExpectedRangeProjection | null {
  if (!range?.session || !range.price || range.session !== lastDrawn) return null;
  const { session, price, horizons } = range;
  if (horizons.length === 0 || ahead.length < Math.max(...horizons.map((h) => h.horizon))) {
    return null;
  }
  const lines = range.thresholds.deviations.flatMap((deviations) =>
    (["low", "high"] as const).map((side) => ({
      id: `expected-range-${String(deviations)}-${side}`,
      dashed: deviations !== range.thresholds.deviations[0],
      points: [
        { session, price },
        ...horizons.flatMap(({ horizon, bands }) => {
          const end = ahead[horizon - 1];
          const band = bands.find((candidate) => candidate.deviations === deviations);
          return end && band ? [{ session: end, price: band[side] }] : [];
        }),
      ],
    })),
  );
  return { lines, ahead };
}
