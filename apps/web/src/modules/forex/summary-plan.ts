import type {
  DecimalString,
  ForexAccount,
  ForexInstrument,
  ForexStrategyDefinition,
  ForexTimeframe,
  MinorUnits,
  SessionDate,
} from "@fetha/contracts";

import { forexSessionsBetween, latestClosedForexSlot, sessionContaining } from "./forex-calendar";
import { computeForexIdeaDefinitionDigest } from "./forex-idea-digest";
import type { ForexSource } from "./forex-types";

const CURRENT_WITHIN_SESSIONS = 5;

export type ForexSummaryPeriod = { from: SessionDate; to: SessionDate };

export type ForexSummaryPlan = {
  period: ForexSummaryPeriod;
  definitionDigest: string;
  settingsDigest: string;
};

export type ForexSummarySettingsInput = {
  source: ForexSource;
  account: ForexAccount;
  capitalMinor: MinorUnits;
  slippagePips: DecimalString;
  instrument: ForexInstrument;
};

// docs/adr/0090 section 10: "the definition with the user's fraction applied" — the content a
// summary's `definitionDigest` hashes, the same way an idea's own digest hashes its snapshot
// (`forex-idea-digest.ts`).
function withFraction(
  definition: ForexStrategyDefinition,
  fraction: DecimalString,
): ForexStrategyDefinition {
  return { ...definition, sizing: { ...definition.sizing, fraction } };
}

export function computeForexSummaryDefinitionDigest(
  definition: ForexStrategyDefinition,
  fraction: DecimalString,
): string {
  return computeForexIdeaDefinitionDigest(withFraction(definition, fraction));
}

export function computeForexSummarySettingsDigest(input: ForexSummarySettingsInput): string {
  return computeForexIdeaDefinitionDigest(input);
}

export type PlanForexSummaryPeriodInput = {
  cachedFirst: Date | null;
  cachedLast: Date | null;
  timeframe: ForexTimeframe;
  now: Date;
};

// docs/adr/0090 section 10: the period a new run would use, clamped to the cached data (first
// cached session to the newest closed one; ADR-0089's "Clamp before calling"). Null only when
// the pair has no cached bar at all — the caller is expected to have already refused
// `history_incomplete` before planning, but this stays total rather than throwing on a gap.
export function planForexSummaryPeriod(
  input: PlanForexSummaryPeriodInput,
): ForexSummaryPeriod | null {
  const { cachedFirst, cachedLast, timeframe, now } = input;
  if (cachedFirst === null || cachedLast === null) return null;
  const newestClosed = latestClosedForexSlot(now, timeframe);
  if (newestClosed === null) return null;
  const cachedLastSession = sessionContaining(cachedLast);
  const to = newestClosed.session <= cachedLastSession ? newestClosed.session : cachedLastSession;
  const from = sessionContaining(cachedFirst);
  if (from > to) return null;
  return { from, to };
}

export type StoredForexSummaryIdentity = {
  definitionDigest: string;
  settingsDigest: string;
  period: ForexSummaryPeriod;
};

// docs/adr/0090 section 10: "current" when both digests equal today's and both ends of the
// stored period are within 5 forex sessions of the period a new run would use.
export function isCurrentForexSummary(
  stored: StoredForexSummaryIdentity,
  planned: StoredForexSummaryIdentity,
): boolean {
  if (stored.definitionDigest !== planned.definitionDigest) return false;
  if (stored.settingsDigest !== planned.settingsDigest) return false;
  return (
    forexSessionsBetween(stored.period.from, planned.period.from) <= CURRENT_WITHIN_SESSIONS &&
    forexSessionsBetween(stored.period.to, planned.period.to) <= CURRENT_WITHIN_SESSIONS
  );
}

export function planForexSummary(
  input: PlanForexSummaryPeriodInput & {
    definition: ForexStrategyDefinition;
    fraction: DecimalString;
    settings: ForexSummarySettingsInput;
  },
): ForexSummaryPlan | null {
  const period = planForexSummaryPeriod(input);
  if (period === null) return null;
  return {
    period,
    definitionDigest: computeForexSummaryDefinitionDigest(input.definition, input.fraction),
    settingsDigest: computeForexSummarySettingsDigest(input.settings),
  };
}
