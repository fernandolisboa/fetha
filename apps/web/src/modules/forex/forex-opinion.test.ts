import { describe, expect, it } from "vitest";
import { MAX_FOREX_RESEARCH_IDEAS_SENT } from "@fetha/contracts";

import {
  forexOpinionIdeaIds,
  groupForexOpinionCards,
  type ForexOpinionVerdictView,
} from "./forex-opinion";
import type { ForexNewIdeaEntry } from "./forex-ideas-order";
import type { ForexIdeaCardModel } from "./idea-card-model";

function model(title: string): ForexIdeaCardModel {
  return { title } as unknown as ForexIdeaCardModel;
}

function fresh(ideaId: string): ForexNewIdeaEntry {
  return { ideaId, strategyId: "fx-trend-sma-50-200", pair: "EURUSD", model: model(ideaId) };
}

function verdict(
  ideaId: string,
  decision: ForexOpinionVerdictView["verdict"],
  alerts: string[] = [],
): ForexOpinionVerdictView {
  return { ideaId, verdict: decision, justification: `why ${ideaId}`, alerts };
}

describe("forexOpinionIdeaIds", () => {
  it("keeps the fresh ideas' own screen order", () => {
    const ideas = [fresh("a"), fresh("b"), fresh("c")];
    expect(forexOpinionIdeaIds(ideas)).toEqual(["a", "b", "c"]);
  });

  it("caps at MAX_FOREX_RESEARCH_IDEAS_SENT", () => {
    const ideas = Array.from({ length: 25 }, (_, index) => fresh(`idea-${String(index)}`));
    const ids = forexOpinionIdeaIds(ideas);
    expect(ids).toHaveLength(MAX_FOREX_RESEARCH_IDEAS_SENT);
    expect(ids[0]).toBe("idea-0");
    expect(ids.at(-1)).toBe(`idea-${String(MAX_FOREX_RESEARCH_IDEAS_SENT - 1)}`);
  });
});

describe("groupForexOpinionCards", () => {
  it("buckets each fresh card under its own verdict, in screen order", () => {
    const ideas = [fresh("a"), fresh("b"), fresh("c")];
    const verdicts = [verdict("a", "enter"), verdict("b", "do_not_enter"), verdict("c", "enter")];
    const groups = groupForexOpinionCards(ideas, verdicts);
    expect(groups.enter.map((entry) => entry.ideaId)).toEqual(["a", "c"]);
    expect(groups.do_not_enter.map((entry) => entry.ideaId)).toEqual(["b"]);
    expect(groups.wait).toEqual([]);
  });

  it("omits a fresh card with no verdict in the answer", () => {
    const ideas = [fresh("a"), fresh("b")];
    const groups = groupForexOpinionCards(ideas, [verdict("a", "wait")]);
    expect(groups.wait.map((entry) => entry.ideaId)).toEqual(["a"]);
    expect(groups.enter).toEqual([]);
    expect(groups.do_not_enter).toEqual([]);
  });

  it("carries the verdict's own justification and alert labels", () => {
    const ideas = [fresh("a")];
    const groups = groupForexOpinionCards(ideas, [verdict("a", "enter", ["Stop largo"])]);
    expect(groups.enter[0]?.verdict.justification).toBe("why a");
    expect(groups.enter[0]?.verdict.alerts).toEqual(["Stop largo"]);
  });
});
