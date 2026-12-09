import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  analysisVerdicts,
  forexResearchAlertSchema,
  type AnalysisVerdictDecision,
  type ForexResearchAlert,
} from "@fetha/contracts";
import { z } from "zod";

import { UserScopedRepository } from "@/lib/user-scoped-repository";
import { forexIdeaScores, forexIdeas } from "@/modules/forex/schema";

import { AnalysesRepository, type CompleteAnalysisInput } from "./analyses-repository";
import { analysisRequests, analysisResults, forexIdeaVerdicts } from "./schema";

export interface NewForexIdeaVerdict {
  ideaId: string;
  position: number;
  verdict: AnalysisVerdictDecision;
  justification: string;
  alerts: readonly ForexResearchAlert[];
  inputsCited: readonly string[];
}

export interface StoredForexIdeaVerdict {
  id: string;
  analysisRequestId: string;
  ideaId: string;
  position: number;
  verdict: AnalysisVerdictDecision;
  justification: string;
  alerts: ForexResearchAlert[];
  inputsCited: string[];
  createdAt: Date;
}

export interface StoredForexResearch {
  id: string;
  createdAt: Date;
  model: string;
  overview: string;
  verdicts: StoredForexIdeaVerdict[];
}

export interface ForexVerdictRecordRow {
  verdict: AnalysisVerdictDecision;
  currency: string;
  scored: number;
  closedByReason: Record<string, number>;
  notFilled: number;
  unscorable: number;
  pnlMinorSum: number;
  pnlMinorAverage: number | null;
}

const verdictSchema = z.enum(analysisVerdicts);
const alertsSchema = z.array(forexResearchAlertSchema);
const inputsCitedSchema = z.array(z.string());

const forexResearchOutputSchema = z.strictObject({
  overview: z.string(),
  ideas: z.array(z.unknown()),
});

// Postgres returns `bigint` as text through the driver (same reasoning as
// `ForexIdeasRepository.record`): a pnl figure stays well under
// `Number.MAX_SAFE_INTEGER`, so a cast past that bound signals a data problem worth surfacing.
function safeIntegerFromBigintText(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`forex idea verdict record: pnl figure ${value} is outside the safe range`);
  }
  return parsed;
}

function toStoredVerdict(row: typeof forexIdeaVerdicts.$inferSelect): StoredForexIdeaVerdict | null {
  const verdict = verdictSchema.safeParse(row.verdict);
  const alerts = alertsSchema.safeParse(row.alerts);
  const inputsCited = inputsCitedSchema.safeParse(row.inputsCited);
  if (!verdict.success || !alerts.success || !inputsCited.success) return null;
  return {
    id: row.id,
    analysisRequestId: row.analysisRequestId,
    ideaId: row.ideaId,
    position: row.position,
    verdict: verdict.data,
    justification: row.justification,
    alerts: alerts.data,
    inputsCited: inputsCited.data,
    createdAt: row.createdAt,
  };
}

// Fetha's verdicts on forex ideas (docs/adr/0090 section 14): append-only, written together with
// the analysis result that accepted them, read only through the session user.
export class ForexResearchRepository extends UserScopedRepository {
  // The result row and every verdict land in one transaction: a failure leaves none of them, so
  // the request keeps no result and the caller can settle it as rejected (as
  // `ResearchRepository.storeAccepted` does for its own subject).
  async storeAccepted(input: {
    requestId: string;
    completion: CompleteAnalysisInput;
    verdicts: readonly NewForexIdeaVerdict[];
  }): Promise<void> {
    const { requestId, completion, verdicts } = input;
    await this.db.transaction(async (tx) => {
      await new AnalysesRepository(this.db, this.currentUser).complete(requestId, completion, tx);
      await tx.insert(forexIdeaVerdicts).values(
        verdicts.map((verdict) => ({
          userId: this.userId,
          analysisRequestId: requestId,
          ideaId: verdict.ideaId,
          position: verdict.position,
          verdict: verdict.verdict,
          justification: verdict.justification,
          alerts: alertsSchema.parse(verdict.alerts),
          inputsCited: [...verdict.inputsCited],
        })),
      );
    });
  }

  // One verdict per idea, the newest first: with no `ideaIds` given, every idea of this user that
  // has one; with `ideaIds`, only those among them that do. An idea with no verdict yet is simply
  // absent from the map.
  async latestPerIdea(ideaIds?: readonly string[]): Promise<Map<string, StoredForexIdeaVerdict>> {
    if (ideaIds !== undefined && ideaIds.length === 0) return new Map();
    const rows = await this.db
      .select()
      .from(forexIdeaVerdicts)
      .where(
        and(
          eq(forexIdeaVerdicts.userId, this.userId),
          ideaIds === undefined ? undefined : inArray(forexIdeaVerdicts.ideaId, [...ideaIds]),
        ),
      )
      .orderBy(desc(forexIdeaVerdicts.createdAt));
    const map = new Map<string, StoredForexIdeaVerdict>();
    for (const row of rows) {
      if (map.has(row.ideaId)) continue;
      const stored = toStoredVerdict(row);
      if (stored !== null) map.set(row.ideaId, stored);
    }
    return map;
  }

  // The latest forex research this user asked for (docs/adr/0090 section 14): its overview, read
  // from the accepted analysis result, and every verdict it carries.
  async latest(): Promise<StoredForexResearch | null> {
    const [row] = await this.db
      .select({
        id: analysisRequests.id,
        createdAt: analysisRequests.requestedAt,
        model: analysisResults.model,
        output: analysisResults.output,
      })
      .from(analysisRequests)
      .innerJoin(
        analysisResults,
        and(
          eq(analysisResults.requestId, analysisRequests.id),
          eq(analysisResults.userId, this.userId),
        ),
      )
      .where(
        and(
          eq(analysisRequests.userId, this.userId),
          eq(analysisRequests.subjectKind, "forex_research"),
          eq(analysisResults.outcome, "accepted"),
        ),
      )
      .orderBy(desc(analysisRequests.requestedAt))
      .limit(1);
    if (!row) return null;
    const output = forexResearchOutputSchema.safeParse(row.output);
    if (!output.success) return null;

    const verdictRows = await this.db
      .select()
      .from(forexIdeaVerdicts)
      .where(
        and(
          eq(forexIdeaVerdicts.userId, this.userId),
          eq(forexIdeaVerdicts.analysisRequestId, row.id),
        ),
      )
      .orderBy(forexIdeaVerdicts.position);

    return {
      id: row.id,
      createdAt: row.createdAt,
      model: row.model ?? "",
      overview: output.data.overview,
      verdicts: verdictRows.flatMap((entry) => toStoredVerdict(entry) ?? []),
    };
  }

  // docs/adr/0090 section 14's "a per-verdict row, separate from the strategies' rows": the same
  // SQL aggregates as `ForexIdeasRepository.record`, grouped by each idea's own latest verdict
  // (not by strategy) and by account currency, over this user's own score rows only.
  async record(): Promise<ForexVerdictRecordRow[]> {
    const latestVerdict = this.db.$with("latest_forex_idea_verdict").as(
      this.db
        .select({
          ideaId: forexIdeaVerdicts.ideaId,
          verdict: forexIdeaVerdicts.verdict,
          rank: sql<number>`row_number() over (partition by ${forexIdeaVerdicts.ideaId} order by ${forexIdeaVerdicts.createdAt} desc)`.as(
            "rank",
          ),
        })
        .from(forexIdeaVerdicts)
        .where(eq(forexIdeaVerdicts.userId, this.userId)),
    );

    const currencyExpr = sql`coalesce(${forexIdeaScores.currency}, ${forexIdeas.settings} -> 'account' ->> 'currency')`;
    const closedCount = (reason: string) =>
      sql<number>`count(*) filter (where ${forexIdeaScores.outcome} = 'closed' and ${forexIdeaScores.closeReason} = ${reason})::int`;

    const rows = await this.db
      .with(latestVerdict)
      .select({
        verdict: latestVerdict.verdict,
        currency: sql<string>`${currencyExpr}`,
        scored: sql<number>`count(*) filter (where ${forexIdeaScores.outcome} <> 'unscorable')::int`,
        notFilled: sql<number>`count(*) filter (where ${forexIdeaScores.outcome} = 'not_filled')::int`,
        unscorable: sql<number>`count(*) filter (where ${forexIdeaScores.outcome} = 'unscorable')::int`,
        stop: closedCount("stop"),
        target: closedCount("target"),
        condition: closedCount("condition"),
        time: closedCount("time"),
        stopOut: closedCount("stop_out"),
        pnlMinorSum: sql<string>`coalesce(sum(${forexIdeaScores.pnlMinor}) filter (where ${forexIdeaScores.outcome} = 'closed'), 0)::bigint`,
        pnlMinorAverage: sql<
          string | null
        >`round(avg(${forexIdeaScores.pnlMinor}) filter (where ${forexIdeaScores.outcome} = 'closed'))::bigint`,
      })
      .from(latestVerdict)
      .where(eq(latestVerdict.rank, 1))
      .innerJoin(
        forexIdeaScores,
        and(eq(forexIdeaScores.ideaId, latestVerdict.ideaId), eq(forexIdeaScores.userId, this.userId)),
      )
      .innerJoin(
        forexIdeas,
        and(eq(forexIdeas.id, latestVerdict.ideaId), eq(forexIdeas.userId, this.userId)),
      )
      .groupBy(latestVerdict.verdict, currencyExpr)
      .orderBy(latestVerdict.verdict);

    return rows.map((row) => ({
      verdict: row.verdict as AnalysisVerdictDecision,
      currency: row.currency,
      scored: row.scored,
      notFilled: row.notFilled,
      unscorable: row.unscorable,
      closedByReason: {
        stop: row.stop,
        target: row.target,
        condition: row.condition,
        time: row.time,
        stop_out: row.stopOut,
      },
      pnlMinorSum: safeIntegerFromBigintText(row.pnlMinorSum) ?? 0,
      pnlMinorAverage: safeIntegerFromBigintText(row.pnlMinorAverage),
    }));
  }
}
