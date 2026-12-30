import { recordAccess } from "@/modules/audit";

import type { RecordReview } from "./recorded-repeats";

export type RecordReviewResult = { status: "review" } & RecordReview;

// The review shows stored fills, so handing it out is a portfolio read.
export async function recordedReview(review: RecordReview): Promise<RecordReviewResult> {
  await recordAccess("portfolio_read");
  return { status: "review", ...review };
}
