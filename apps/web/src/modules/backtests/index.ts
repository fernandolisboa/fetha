// The identifiers a consumer outside this module actually
// reaches for (route handlers and pages under app/): server pieces only.
// Client components live in ./client, kept off this barrel so a "use
// client" boundary never pulls the repository (and its `next/headers`
// chain) into a client bundle.
export {
  ActiveBacktestRunLimitError,
  BacktestRunAlreadyCompleteError,
  BacktestRunClaimError,
  BacktestRunNotFoundError,
} from "./backtest-run-repository";
export { isActiveRun, isDiscardedRun } from "./run-status";
export { resolveStructure, runBacktestChunk, StructureNotFoundError } from "./run-chunk";
export { backtestCandleBounds } from "./candle-bounds";
export { DEFAULT_COST_MODEL, DEFAULT_WALK_FORWARD_WINDOW } from "./default-config";
export { reportHref } from "./report-href";
export {
  startBacktestRun,
  type StartBacktestRunError,
  type StartBacktestRunInput,
  type StartBacktestRunResult,
} from "./start-run";
export {
  getBacktestCdiCurve,
  getMyActiveBacktestRuns,
  getMyBacktestRun,
  getMyBacktestRunStatus,
  getMyBacktestRunsForStrategy,
  getMyComparison,
} from "./queries";
export { compareHref, comparedRunIds, MAX_COMPARED_RUNS, requestedRunIds } from "./comparison";
export { ComparisonView } from "./components/comparison-view";
export { CompareRunsPicker } from "./components/compare-runs-picker";
export { ReadingNotes } from "./components/reading-notes";
export { ReportPanel } from "./components/report-panel";
export {
  IN_PROGRESS_RUNS_HREF,
  runErrorMessage,
  isResumableRunError,
  runStatusLabel,
  t,
} from "./strings";
export { BacktestsDataExport } from "./data-export";
