import { z } from "zod";

import { t } from "./strings";

// `/api/forex/summaries`'s non-200 body (`forex-summary-request.ts`): `message`, when present,
// is already fixed copy chosen server-side (`computedErrorCopy`), never the engine's own
// message, so showing it on the client breaks no rule.
const forexSummaryErrorBodySchema = z.object({
  status: z.string(),
  message: z.string().optional(),
});

// 401 means the session is gone, not that the computation failed: a distinct copy tells the
// user to sign in again instead of implying the backtest itself broke.
export async function forexSummaryErrorMessage(response: Response): Promise<string> {
  if (response.status === 401) return t.summaries.sessionExpired;
  if (response.status === 429) return t.summaries.rateLimited;
  try {
    const body: unknown = await response.json();
    const parsed = forexSummaryErrorBodySchema.safeParse(body);
    if (parsed.success && parsed.data.message !== undefined) return parsed.data.message;
  } catch {
    // Not JSON, or already consumed: fall through to the generic copy.
  }
  return t.summaries.failed;
}
