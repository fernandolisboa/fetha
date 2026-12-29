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
  scoringPanels,
  TrackRecordPanel,
  t,
  type ScoringPanelId,
} from "@/modules/decisions";
import { getSuggestionCalibration, SuggestionCalibrationPanel, t as radarT } from "@/modules/radar";
import { EmptyState, PageHeader, Panel, t as shellStrings } from "@/modules/shell";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.journal}` };

const JOURNAL_GRID =
  "grid grid-cols-[minmax(0,1fr)] items-start gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]";

const panelTitles: Record<ScoringPanelId, string> = {
  hitRate: t.trackRecord.hitRateLabel,
  calibration: t.trackRecord.calibrationTitle,
  pnlOverTime: t.trackRecord.pnlOverTimeTitle,
  aiCalibration: t.trackRecord.aiCalibrationTitle,
  paper: t.trackRecord.paperTitle,
  research: t.research.calibration.title,
  suggestions: radarT.calibration.title,
};

export default async function JournalPage() {
  await requirePageUser();
  const [decisions, analyses, researchCalibration, suggestionCalibration] = await Promise.all([
    getMyDecisions(),
    getMyJournalAnalyses(),
    getMyResearchCalibration(),
    getSuggestionCalibration(),
  ]);
  const shared = {
    research: researchCalibration.reduce((sum, line) => sum + line.scored + line.unscorable, 0),
    suggestions: suggestionCalibration.overall.scored,
  };
  const empty = decisions.length === 0 && analyses.length === 0;

  const [scores, record, paper, analysisScores, analysisRecord] = await Promise.all([
    getMyDecisionScores(decisions.map((decision) => decision.id)),
    getMyTrackRecordStats(),
    getMyPaperTrackRecordStats(),
    getMyAnalysisScores(analyses.map((analysis) => analysis.id)),
    getMyAnalysisTrackRecordStats(),
  ]);
  const { shown, waiting } = scoringPanels({
    hitRate: record.claimsScoredCount,
    calibration: record.confidenceBuckets.length,
    pnlOverTime: record.pnlOverTime.length,
    aiCalibration: analysisRecord.scoredCount,
    paper: paper.scoredCount,
    ...shared,
  });

  const { title, sentence, action } = shellStrings.emptyStates.journal;
  const main = (
    <Panel>
      {empty ? (
        <EmptyState
          title={title}
          sentence={sentence}
          action={{ label: action, href: "/carteira" }}
        />
      ) : (
        <JournalTimeline
          decisions={decisions}
          analyses={analyses}
          scores={scores}
          analysisScores={analysisScores}
        />
      )}
    </Panel>
  );

  return (
    <div className="@container flex flex-col gap-8 px-5 py-8">
      <div className="flex flex-col gap-2">
        <PageHeader overline={t.journal.overline} headline={t.journal.title} />
        {!empty && shown.size === 0 && (
          <p className="text-muted-foreground text-[13px]" data-testid="journal-waiting">
            {t.trackRecord.waitingForFirst}
          </p>
        )}
      </div>

      {shown.size === 0 ? (
        main
      ) : (
        <div className={JOURNAL_GRID}>
          {main}
          <div className="flex flex-col gap-[14px]" data-testid="journal-scores">
            <TrackRecordPanel stats={record} analysisStats={analysisRecord} shown={shown} />
            {shown.has("paper") && <PaperTrackRecordPanel stats={paper} />}
            {shown.has("research") && (
              <ResearchCalibrationPanel calibration={researchCalibration} />
            )}
            {shown.has("suggestions") && <SuggestionCalibrationPanel />}
            {!empty && waiting.length > 0 && (
              <p className="text-muted-foreground text-[12px]">
                {t.trackRecord.stillWaiting(waiting.map((id) => panelTitles[id]).join(", "))}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
