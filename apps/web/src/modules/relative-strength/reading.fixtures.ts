import { tickerSchema, type RelativeStrengthReading } from "@fetha/contracts";

import { e2eRanking } from "./e2e-ranking";

export function readingFixture(): RelativeStrengthReading {
  return e2eRanking("2026-12-22", tickerSchema.parse("FTAA3"));
}
