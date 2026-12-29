import type { Metadata } from "next";

import { requirePageUser } from "@/modules/auth";
import {
  getMyAnalysisScores,
  getMyAnalysisTrackRecordStats,
  getMyDecisionScores,
  getMyDecisions,
  getMyJournalAnalyses,
  getMyResearchCalibration,
  getMyPaperTrackRecordStats,
  getMyTrackRecordStats,
  JournalTimeline,
  ResearchCalibrationPanel,
  PaperTrackRecordPanel,
  TrackRecordPanel,
  t,
} from "@/modules/decisions";
import { SuggestionCalibrationPanel } from "@/modules/radar";
import { EmptyState, PageHeader, Panel, t as shellStrings } from "@/modules/shell";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.journal}` };

const JOURNAL_GRID =
  "grid grid-cols-[minmax(0,1fr)] items-start gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]";

export default async function JournalPage() {
  await requirePageUser();
  const [decisions, analyses, researchCalibration] = await Promise.all([
    getMyDecisions(),
    getMyJournalAnalyses(),
    getMyResearchCalibration(),
  ]);

  if (decisions.length === 0 && analyses.length === 0) {
    const { title, sentence, action } = shellStrings.emptyStates.journal;
    return (
      <div className="@container flex flex-col gap-8 px-5 py-8">
        <PageHeader overline={t.journal.overline} headline={t.journal.title} />

        <div className={JOURNAL_GRID}>
          <Panel>
            <EmptyState
              title={title}
              sentence={sentence}
              action={{ label: action, href: "/carteira" }}
            />
          </Panel>

          <div className="flex flex-col gap-[14px]">
            <ResearchCalibrationPanel calibration={researchCalibration} />
            <SuggestionCalibrationPanel />
          </div>
        </div>
      </div>
    );
  }

  const [
    scores,
    trackRecordStats,
    paperTrackRecordStats,
    analysisScores,
    analysisTrackRecordStats,
  ] = await Promise.all([
    getMyDecisionScores(decisions.map((decision) => decision.id)),
    getMyTrackRecordStats(),
    getMyPaperTrackRecordStats(),
    getMyAnalysisScores(analyses.map((analysis) => analysis.id)),
    getMyAnalysisTrackRecordStats(),
  ]);

  return (
    <div className="@container flex flex-col gap-8 px-5 py-8">
      <PageHeader overline={t.journal.overline} headline={t.journal.title} />

      <div className={JOURNAL_GRID}>
        <Panel>
          <JournalTimeline
            decisions={decisions}
            analyses={analyses}
            scores={scores}
            analysisScores={analysisScores}
          />
        </Panel>

        <div className="flex flex-col gap-[14px]">
          <TrackRecordPanel stats={trackRecordStats} analysisStats={analysisTrackRecordStats} />
          {paperTrackRecordStats.scoredCount > 0 && (
            <PaperTrackRecordPanel stats={paperTrackRecordStats} />
          )}
          <ResearchCalibrationPanel calibration={researchCalibration} />
          <SuggestionCalibrationPanel />
        </div>
      </div>
    </div>
  );
}
