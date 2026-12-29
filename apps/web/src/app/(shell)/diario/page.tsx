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

export default async function JournalPage() {
  await requirePageUser();
  const [decisions, analyses, researchCalibration] = await Promise.all([
    getMyDecisions(),
    getMyJournalAnalyses(),
    getMyResearchCalibration(),
  ]);

  if (decisions.length === 0 && analyses.length === 0) {
    return (
      <div className="flex flex-col gap-8 px-5 py-8">
        <EmptyState sentence={shellStrings.emptyStates.journal.sentence} />
        <div className="mx-auto flex w-full max-w-xl flex-col gap-[14px]">
          <ResearchCalibrationPanel calibration={researchCalibration} />
          <SuggestionCalibrationPanel />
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

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]">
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
