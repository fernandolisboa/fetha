import { and, desc, eq, inArray } from "drizzle-orm";
import {
  analysisVerdicts,
  forexResearchAlertSchema,
  type AnalysisVerdictDecision,
  type ForexResearchAlert,
} from "@fetha/contracts";
import { z } from "zod";

import { getForexIdeaRecordByGroup } from "@/modules/forex";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import { AnalysesRepository, type CompleteAnalysisInput } from "./analyses-repository";
import { forexIdeaVerdicts } from "./schema";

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

function toStoredVerdict(
  row: typeof forexIdeaVerdicts.$inferSelect,
): StoredForexIdeaVerdict | null {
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

  // docs/adr/0090 section 14's "a per-verdict row, separate from the strategies' rows": every
  // idea of this user's own that has a verdict, grouped by that idea's own latest verdict
  // (instead of by strategy), reusing `forex`'s own aggregation
  // (`getForexIdeaRecordByGroup`/`ForexIdeasRepository.recordByGroup`) rather than this module
  // reaching into `forex`'s schema itself (ARCHITECTURE.md: only a schema file may do that, and
  // this one is not it).
  async record(): Promise<ForexVerdictRecordRow[]> {
    const latest = await this.latestPerIdea();
    if (latest.size === 0) return [];
    const groups = new Map(
      Array.from(latest.entries(), ([ideaId, verdict]) => [ideaId, verdict.verdict]),
    );
    const rows = await getForexIdeaRecordByGroup(this.currentUser, groups);
    return rows.map((row) => ({
      verdict: row.group as AnalysisVerdictDecision,
      currency: row.currency,
      scored: row.scored,
      notFilled: row.notFilled,
      unscorable: row.unscorable,
      closedByReason: row.closedByReason,
      pnlMinorSum: row.pnlMinorSum,
      pnlMinorAverage: row.pnlMinorAverage,
    }));
  }
}
