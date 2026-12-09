import { z } from "zod";

import { analysisVerdicts } from "./analysis";

// The most ideas one "Pedir a opinião do Fetha" click sends to the model (docs/adr/0090 section
// 14); the rest stay engine-only on the screen.
export const MAX_FOREX_RESEARCH_IDEAS_SENT = 20;

// The reply's token budget (docs/adr/0090 section 14, same reasoning as docs/adr/0076): twenty
// ideas at the largest the bounds below allow come to about 10 000 tokens of JSON, and the
// model's own thinking is billed against the same limit. Past this the reply is cut off and
// rejected as incomplete.
export const FOREX_RESEARCH_MAX_OUTPUT_TOKENS = 20_000;

export const forexResearchAlerts = [
  "against_reading_trend",
  "weak_evidence",
  "few_backtest_operations",
  "high_leverage",
  "swap_cost",
  "correlated_ideas",
  "wide_stop",
  "stale_conversion",
] as const;
export const forexResearchAlertSchema = z.enum(forexResearchAlerts);
export type ForexResearchAlert = z.infer<typeof forexResearchAlertSchema>;

const prose = (max: number) => z.string().trim().min(1).max(max);

// `forex-research@1` (docs/adr/0090 section 14): one verdict per idea sent, words from closed
// lists plus prose whose every figure is a figure of the facts. No outlook and no likelihood: an
// idea is scored on the lot the engine priced, never on a number the model wrote.
export const forexResearchIdeaOutputSchema = z.strictObject({
  idea: z.string().min(1).max(40),
  verdict: z.enum(analysisVerdicts),
  justification: prose(600),
  alerts: z
    .array(forexResearchAlertSchema)
    .max(5)
    .refine((alerts) => new Set(alerts).size === alerts.length, {
      message: "alerts must not repeat",
    }),
  inputsCited: z.array(z.string().min(1).max(80)).min(1).max(8),
});
export type ForexResearchIdeaOutput = z.infer<typeof forexResearchIdeaOutputSchema>;

export const forexResearchOutputSchema = z.strictObject({
  overview: prose(800),
  ideas: z.array(forexResearchIdeaOutputSchema).min(1).max(MAX_FOREX_RESEARCH_IDEAS_SENT),
});
export type ForexResearchOutput = z.infer<typeof forexResearchOutputSchema>;
