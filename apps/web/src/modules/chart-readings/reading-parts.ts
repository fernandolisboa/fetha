import type { ChartFigure, ChartReadings } from "@fetha/engine";

type Level = ChartReadings["levels"][number];

// The engine tests a level against its zone and takes the role from the level's price, so a close
// inside the zone can leave the two disagreeing: a tested level is named by what it did.
export function levelRole({ role, test }: Level): Level["role"] {
  if (test === null) return role;
  return test === "support_test" ? "support" : "resistance";
}

export function figureId({ kind, confirmedAt, points }: ChartFigure): string {
  return `${kind}-${confirmedAt}-${points[0]?.session ?? ""}-${points.at(-1)?.session ?? ""}`;
}
