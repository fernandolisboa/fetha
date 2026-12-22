import { chartOutcomeThresholds, type ChartOutcome, type ChartReadingKind } from "@fetha/engine";

export type TrackRecordVerdict =
  "insufficient_sample" | "better" | "worse" | "mixed" | "no_difference";

export function trackRecordOf(
  outcomes: readonly ChartOutcome[],
  kind: ChartReadingKind,
): ChartOutcome[] {
  return chartOutcomeThresholds.horizons.flatMap((horizon) =>
    outcomes.filter((outcome) => outcome.kind === kind && outcome.horizon === horizon),
  );
}

export function verdictOf(record: readonly ChartOutcome[]): TrackRecordVerdict {
  if (record.every((outcome) => outcome.verdict === "insufficient_sample")) {
    return "insufficient_sample";
  }
  const better = record.some((outcome) => outcome.verdict === "better_than_ordinary");
  const worse = record.some((outcome) => outcome.verdict === "worse_than_ordinary");
  if (better && worse) return "mixed";
  if (better) return "better";
  return worse ? "worse" : "no_difference";
}
