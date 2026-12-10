import { describe, expect, it } from "vitest";

import { analysisSubjectKinds, analysisObjectKinds, type AnalysisInputs } from "./analysis";
import { checkResearchCitations, checkResearchIdeas } from "./research";
import {
  forexResearchAlerts,
  forexResearchOutputSchema,
  FOREX_RESEARCH_MAX_OUTPUT_TOKENS,
  MAX_FOREX_RESEARCH_IDEAS_SENT,
  type ForexResearchOutput,
} from "./forex-research";

const inputs: AnalysisInputs = {
  subject: "forex_research",
  facts: {
    ideas: [
      {
        pair: "EURUSD",
        side: "buy",
        pricing: { maxLoss: "−R$ 120,00", target: "R$ 32,20" },
      },
      {
        pair: "USDJPY",
        side: "sell",
        pricing: { maxLoss: "−R$ 300,00", target: "R$ 65,10" },
      },
    ],
  },
};

function reply(overrides: Partial<ForexResearchOutput> = {}): ForexResearchOutput {
  return {
    overview: "Das duas ideias, só a primeira tem risco que cabe no bolso.",
    ideas: [
      {
        idea: "ideas.0",
        verdict: "enter",
        justification: "A perda máxima é de −R$ 120,00 e o alvo fica em R$ 32,20.",
        alerts: ["wide_stop"],
        inputsCited: ["ideas.0.pricing.maxLoss", "ideas.0.pricing.target"],
      },
      {
        idea: "ideas.1",
        verdict: "do_not_enter",
        justification: "A perda máxima de −R$ 300,00 é grande para o alvo.",
        alerts: [],
        inputsCited: ["ideas.1.pricing.maxLoss"],
      },
    ],
    ...overrides,
  };
}

describe("analysis subjects", () => {
  it("forex_research is a subject of its own, apart from the single-object ones", () => {
    expect(analysisSubjectKinds).toContain("forex_research");
    expect(analysisObjectKinds).not.toContain("forex_research");
  });
});

describe("forexResearchOutputSchema", () => {
  it("accepts a reply that answers each idea with a closed verdict", () => {
    expect(forexResearchOutputSchema.safeParse(reply()).success).toBe(true);
  });

  it("refuses a verdict outside the closed list", () => {
    const bad = reply();
    expect(
      forexResearchOutputSchema.safeParse({ ...bad, ideas: [{ ...bad.ideas[0], verdict: "buy" }] })
        .success,
    ).toBe(false);
  });

  it("refuses an alert outside the closed list", () => {
    const bad = reply();
    expect(
      forexResearchOutputSchema.safeParse({
        ...bad,
        ideas: [{ ...bad.ideas[0], alerts: ["insider_trading"] }],
      }).success,
    ).toBe(false);
  });

  it("refuses a repeated alert and more than five alerts", () => {
    const [first] = reply().ideas;
    expect(
      forexResearchOutputSchema.safeParse({
        ...reply(),
        ideas: [{ ...first, alerts: ["wide_stop", "wide_stop"] }],
      }).success,
    ).toBe(false);
    expect(
      forexResearchOutputSchema.safeParse({
        ...reply(),
        ideas: [{ ...first, alerts: forexResearchAlerts.slice(0, 6) }],
      }).success,
    ).toBe(false);
  });

  it("refuses a numeric verdict and any field of the contract it does not have", () => {
    const [first] = reply().ideas;
    expect(
      forexResearchOutputSchema.safeParse({ ...reply(), ideas: [{ ...first, verdict: 1 }] })
        .success,
    ).toBe(false);
    expect(
      forexResearchOutputSchema.safeParse({ ...reply(), ideas: [{ ...first, outlook: null }] })
        .success,
    ).toBe(false);
  });

  it("refuses a reply with no ideas or an empty overview", () => {
    expect(forexResearchOutputSchema.safeParse(reply({ ideas: [] })).success).toBe(false);
    expect(forexResearchOutputSchema.safeParse(reply({ overview: "  " })).success).toBe(false);
  });
});

describe("checkResearchIdeas over a forex research reply", () => {
  it("accepts a reply that covers every idea sent exactly once, in any order", () => {
    const [first, second] = reply().ideas;
    expect(checkResearchIdeas(inputs, reply())).toEqual({ ok: true });
    expect(
      checkResearchIdeas(inputs, reply({ ideas: second && first ? [second, first] : [] })),
    ).toEqual({ ok: true });
  });

  it("reports a skipped idea as missing", () => {
    const [first] = reply().ideas;
    expect(checkResearchIdeas(inputs, reply({ ideas: first ? [first] : [] }))).toEqual({
      ok: false,
      problem: "missing",
    });
  });

  it("reports an idea answered twice as duplicate", () => {
    const [first] = reply().ideas;
    expect(checkResearchIdeas(inputs, reply({ ideas: first ? [first, first] : [] }))).toEqual({
      ok: false,
      problem: "duplicate",
    });
  });
});

describe("checkResearchCitations over a forex research reply", () => {
  it("accepts figures that are in the facts, in the overview and in every justification", () => {
    expect(checkResearchCitations(inputs, reply())).toEqual({ ok: true });
  });

  it("refuses a figure in a justification that no fact holds", () => {
    const [first, second] = reply().ideas;
    const output = reply({
      ideas: [
        first,
        second && { ...second, justification: "Pode render R$ 999,00 se tudo der certo." },
      ].flatMap((entry) => (entry ? [entry] : [])),
    });
    expect(checkResearchCitations(inputs, output)).toEqual({
      ok: false,
      uncitedFigures: ["999,00"],
      unknownPaths: [],
    });
  });

  it("refuses a cited path that names no fact", () => {
    const [first, second] = reply().ideas;
    const output = reply({
      ideas: [first && { ...first, inputsCited: ["ideas.0.pricing.spread"] }, second].flatMap(
        (entry) => (entry ? [entry] : []),
      ),
    });
    expect(checkResearchCitations(inputs, output)).toEqual({
      ok: false,
      uncitedFigures: [],
      unknownPaths: ["ideas.0.pricing.spread"],
    });
  });
});

describe("the reply's size bounds", () => {
  it("keeps twenty ideas at the largest the schema allows within half the token budget", () => {
    const largest: ForexResearchOutput = {
      overview: "x".repeat(800),
      ideas: Array.from({ length: MAX_FOREX_RESEARCH_IDEAS_SENT }, (_, position) => ({
        idea: `ideas.${String(position)}`,
        verdict: "wait" as const,
        justification: "x".repeat(600),
        alerts: forexResearchAlerts.slice(0, 5),
        inputsCited: Array.from({ length: 8 }, () => "x".repeat(80)),
      })),
    };
    expect(forexResearchOutputSchema.safeParse(largest).success).toBe(true);
    // A conservative three characters to the token, against half the budget: the rest is the
    // model's thinking.
    expect(JSON.stringify(largest).length / 3).toBeLessThan(FOREX_RESEARCH_MAX_OUTPUT_TOKENS / 2);
  });

  it("refuses a justification, a citation list or an overview past its bound", () => {
    const base = { idea: "ideas.0", verdict: "enter" as const, alerts: [] };
    const idea = { ...base, justification: "ok", inputsCited: ["ideas.0.pricing.maxLoss"] };
    const parse = (ideas: unknown[], overview = "ok") =>
      forexResearchOutputSchema.safeParse({ overview, ideas }).success;
    expect(parse([idea])).toBe(true);
    expect(parse([{ ...idea, justification: "x".repeat(601) }])).toBe(false);
    expect(parse([{ ...idea, inputsCited: Array(9).fill("ideas.0.pricing.maxLoss") }])).toBe(false);
    expect(parse([idea], "x".repeat(801))).toBe(false);
  });
});
