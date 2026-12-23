import { relativeStrengthReadingSchema, type RelativeStrengthReading } from "@fetha/contracts";
import { relativeStrengthThresholds } from "@fetha/engine";
import { Decimal } from "decimal.js";

export function e2eRanking(session: string, ticker: string): RelativeStrengthReading {
  const { minimumRanked: size, groups } = relativeStrengthThresholds;
  const others = Array.from({ length: size - 1 }, (_, at) => {
    const index = at + 1;
    const letter = (offset: number) => String.fromCharCode(65 + offset);
    return `FT${letter(Math.floor(index / 26))}${letter(index % 26)}3`;
  });
  const third = size / groups;
  return relativeStrengthReadingSchema.parse({
    session,
    from: `${String(Number(session.slice(0, 4)) - 1)}-01-05`,
    to: `${String(Number(session.slice(0, 4)) - 1)}-12-05`,
    ranked: [ticker, ...others].map((name, index) => ({
      ticker: name,
      momentum: new Decimal(size / 2 - index).div(100).toFixed(6),
      rank: index + 1,
      group: index < third ? "strongest" : index < size - third ? "middle" : "weakest",
    })),
    excluded: [{ ticker: "FTHX3", reason: "short_history" }],
    median: "0.005000",
  });
}
