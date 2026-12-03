import type {
  DecimalString,
  ForexAccount,
  ForexInstrument,
  ForexStrategyDefinition,
  ForexUnits,
  Instant,
  MinorUnits,
  SessionDate,
} from "@fetha/contracts";
import type {
  AccountMoney,
  ForexSizeLimit,
  ForexSwapAccrual,
  IndicatorReading,
  MarketView,
  NoteCode,
  Provenance,
  Side,
} from "../../api";

export type ForexStrategyVersion = { id: string; definition: ForexStrategyDefinition };
export type ForexBacktestConfig = {
  strategy: ForexStrategyVersion;
  instrument: ForexInstrument;
  account: ForexAccount;
  period: { from: SessionDate; to: SessionDate };
  initialCapital: MinorUnits;
  slippagePips: DecimalString;
  walkForward: { windowSessions: number } | null;
};
export type RunForexBacktestInput = { view: MarketView; config: ForexBacktestConfig };

export type ForexCloseReason =
  "stop" | "target" | "condition" | "opposite_signal" | "time" | "stop_out" | "period_end";
export const forexCloseReasons = [
  "stop",
  "target",
  "condition",
  "opposite_signal",
  "time",
  "stop_out",
  "period_end",
] as const satisfies readonly ForexCloseReason[];

export type ForexMissedEntryReason = "conflicting_sides" | "levels_crossed" | "unsizeable";
export const forexMissedEntryReasons = [
  "conflicting_sides",
  "levels_crossed",
  "unsizeable",
] as const satisfies readonly ForexMissedEntryReason[];
export type ForexMissedEntry = {
  signalAt: Instant;
  side: Side | null;
  reason: ForexMissedEntryReason;
};

export type ForexSimulatedOperation = {
  id: string;
  side: Side;
  units: ForexUnits;
  lots: DecimalString;
  signalAt: Instant;
  openedAt: Instant;
  entryReference: DecimalString;
  entry: DecimalString;
  stop: DecimalString;
  target: DecimalString | null;
  risk: AccountMoney;
  limitedBy: ForexSizeLimit;
  closedAt: Instant;
  exitReference: DecimalString;
  exit: DecimalString;
  closeReason: ForexCloseReason;
  pricePnl: AccountMoney;
  swap: ForexSwapAccrual | null;
  spread: AccountMoney;
  slippage: AccountMoney;
  pnl: AccountMoney;
};
export type ForexEquityPoint = {
  session: SessionDate;
  at: Instant;
  equity: AccountMoney;
  cash: AccountMoney;
  drawdown: DecimalString;
};
export type ForexBacktestMetrics = {
  sessions: number;
  operations: number;
  totalReturn: DecimalString;
  cagr: DecimalString | null;
  maxDrawdown: DecimalString;
  sharpe: DecimalString | null;
  winRate: DecimalString | null;
  profitFactor: DecimalString | null;
  exposure: DecimalString;
  stopOuts: number;
  spread: AccountMoney;
  slippage: AccountMoney;
  swap: AccountMoney;
};
export type ForexWalkForwardWindow = {
  from: SessionDate;
  to: SessionDate;
  metrics: ForexBacktestMetrics;
};
export type ForexLevelKind = "distance" | "level";
export const forexLevelKinds = ["distance", "level"] as const satisfies readonly ForexLevelKind[];
export type ForexSignalLevel =
  { kind: "distance"; distance: DecimalString } | { kind: "level"; price: DecimalString };
export type ForexEntrySignal = {
  side: Side;
  at: Instant;
  session: SessionDate;
  stop: ForexSignalLevel;
  target: ForexSignalLevel | null;
  indicators: IndicatorReading[];
};
export type ForexBacktestRun = {
  config: ForexBacktestConfig;
  operations: ForexSimulatedOperation[];
  missedEntries: ForexMissedEntry[];
  equityCurve: ForexEquityPoint[];
  metrics: ForexBacktestMetrics;
  walkForward: ForexWalkForwardWindow[] | null;
  signalAtEnd: ForexEntrySignal | null;
  notes: ForexBacktestNote[];
  provenance: Provenance;
};
export const MAX_FOREX_BACKTEST_BARS = 20000;

// ADR-0089 section 4 adds these two members to `forexDefaults`, which lives in the frozen
// `api.ts`; they move there with the public method.
export const forexBacktestDefaults = { slippagePips: "0.5", sessionsPerYear: 260 } as const;

// ADR-0089 section 10 appends these four to `noteCodes` in the frozen `api.ts`; they move there
// with the public method, and `ForexBacktestRun.notes` becomes `Note[]` again.
export const forexBacktestNoteCodes = [
  "forex_costs_simplified",
  "intrabar_stop_assumed",
  "swap_rounded_to_zero",
  "missing_bars",
] as const;
export type ForexBacktestNote = {
  code: NoteCode | (typeof forexBacktestNoteCodes)[number];
  message: string;
};
