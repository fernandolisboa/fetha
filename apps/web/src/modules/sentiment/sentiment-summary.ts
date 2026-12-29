import type { FilingTone } from "@fetha/contracts";

export type ToneCounts = Record<FilingTone, number>;

export function toneCounts(tones: readonly FilingTone[]): ToneCounts {
  const counts: ToneCounts = { positive: 0, neutral: 0, negative: 0 };
  for (const tone of tones) {
    counts[tone] += 1;
  }
  return counts;
}
