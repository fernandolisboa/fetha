import {
  analysisOutputV3Schema,
  filingLabelOutputSchema,
  forexResearchOutputSchema,
  researchOutputSchema,
  FOREX_RESEARCH_MAX_OUTPUT_TOKENS,
  RESEARCH_MAX_OUTPUT_TOKENS,
  type FilingLabelInputs,
  type AnalysisInputs,
  type AnalysisObjectKind,
  type AnalysisSubjectKind,
  type ModelFamily,
} from "@fetha/contracts";

import * as analysisV3 from "./analysis/v3";
import * as chatV6 from "./chat/v6";
import * as chatWebSearchV1 from "./chat-web-search/v1";
import * as filingLabelV1 from "./filing-label/v1";
import * as forexResearchV1 from "./forex-research/v1";
import * as researchV1 from "./research/v1";

export interface AnalysisPrompt {
  version: string;
  system: string;
  render: (inputs: AnalysisInputs & { subject: AnalysisObjectKind }) => string;
  // The contract a reply to this version is checked against (docs/adr/0067).
  outputSchema: typeof analysisOutputV3Schema;
}

// The prompt every new request uses; older versions stay in `./analysis/`
// so a stored request always names text that still exists in the repository.
export const analysisPrompt: AnalysisPrompt = {
  ...analysisV3,
  outputSchema: analysisOutputV3Schema,
};

export interface ResearchPrompt {
  version: string;
  system: string;
  render: (inputs: AnalysisInputs) => string;
  // The contract a reply is checked against (docs/adr/0076).
  outputSchema: typeof researchOutputSchema;
  maxOutputTokens: number;
}

// The prompt of "Obter sugestões" (docs/adr/0076): one call over all the ideas of a research,
// apart from the single-object analysis above because its contract, checks and fixtures differ.
export const researchPrompt: ResearchPrompt = {
  ...researchV1,
  outputSchema: researchOutputSchema,
  maxOutputTokens: RESEARCH_MAX_OUTPUT_TOKENS,
};

export interface ForexResearchPrompt {
  version: string;
  system: string;
  render: (inputs: AnalysisInputs) => string;
  // The contract a reply is checked against (docs/adr/0090 section 14).
  outputSchema: typeof forexResearchOutputSchema;
  maxOutputTokens: number;
}

// The prompt of "Pedir a opinião do Fetha" on the forex screen (docs/adr/0090 section 14): one
// call over all the ideas of a click, same pattern as `researchPrompt` but its own contract,
// checks and fixtures.
export const forexResearchPrompt: ForexResearchPrompt = {
  ...forexResearchV1,
  outputSchema: forexResearchOutputSchema,
  maxOutputTokens: FOREX_RESEARCH_MAX_OUTPUT_TOKENS,
};

// The newest id of each family this repository was checked against: the
// floor `apps/web`'s model resolver never returns anything older than, and
// what a call uses when the Models API is unreachable or no key is
// configured (docs/adr/0068).
export const pinnedModels: Record<ModelFamily, string> = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-6",
  opus: "claude-opus-5-6",
};

// What a 400 or 404 on the resolved model is retried on, once. One
// generation behind the floor where there is one, because a key's own
// organization can lack the floor model: Opus 5.6 answers a 400 under zero
// data retention (docs/adr/0068, amendment of 2026-12-22).
export const retryModels: Record<ModelFamily, string> = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-5",
  opus: "claude-opus-5-5",
};

// ADR-0009: Opus for thesis and counter-thesis on capital at stake and for
// strategy critique, Sonnet for the routine daily report a signal is. A
// suggestion puts capital at stake like an operation (docs/adr/0067). A
// family rather than a pinned id, so a user who keeps the default picks up
// a newer release automatically (docs/adr/0068).
export const defaultAnalysisFamilies: Record<AnalysisSubjectKind, ModelFamily> = {
  signal: "sonnet",
  contemplated_operation: "opus",
  held_operation: "opus",
  backtest_run: "opus",
  suggestion: "opus",
  // Opus judges ideas that put capital at stake, like a suggestion's own analysis (docs/adr/0076).
  research: "opus",
  // Same reasoning as `research` (docs/adr/0090 section 14): a forex idea also puts capital at
  // stake, even though the module itself places no order.
  forex_research: "opus",
};

export interface FilingLabelPrompt {
  version: string;
  system: string;
  render: (inputs: FilingLabelInputs) => string;
  outputSchema: typeof filingLabelOutputSchema;
}

export const filingLabelPrompt: FilingLabelPrompt = {
  ...filingLabelV1,
  outputSchema: filingLabelOutputSchema,
};

// docs/adr/0065 / docs/adr/0068: the cheapest family; a label is a
// closed-list classification and one plain sentence. Haiku has no
// server-side fallback, so its client sends no `fallbacks`.
export const filingLabelFamily: ModelFamily = "haiku";

// The prompt of the chat on asset, option, operation and exchange-rate screens (docs/adr/0095, 0097,
// 0099): the reply is prose over tool facts, so it has no output schema; the figure check is the
// contract.
export const chatPrompt = chatV6;
export type {
  ChatQuestion,
  ChatReplyProblems,
  ChatSubjectFacts,
  PastChatExchange,
} from "./chat/v6";

// The separate call that runs one search for the chat (docs/adr/0098): a long page and no
// judgment, so the cheapest family.
export const webSearchPrompt = chatWebSearchV1;
export const webSearchFamily: ModelFamily = "haiku";
