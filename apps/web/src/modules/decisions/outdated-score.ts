import { sql } from "drizzle-orm";

import { operations } from "../portfolio/schema";

import { decisions, decisionScores } from "./schema";

// A held-operation score written before its operation's fills were last corrected (ADR-0022
// "correcting a closed operation"). Correlates on `decision_scores` alone, so a query selecting
// it must join another table: drizzle drops column qualifiers from a single-table selection.
export const scoreIsOutdated = sql<boolean>`exists (
  select 1 from ${decisions}
  inner join ${operations}
    on ${operations.id} = ${decisions.operationId} and ${operations.userId} = ${decisions.userId}
  where ${decisions.id} = ${decisionScores.decisionId}
    and ${operations.fillsRevisedAt} >= ${decisionScores.scoredAt}
)`;
