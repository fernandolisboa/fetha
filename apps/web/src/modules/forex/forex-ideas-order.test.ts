import { describe, expect, it } from "vitest";

import { forexIdeaSections, type ForexOpenIdeaEntry } from "./forex-ideas-order";
import type { ForexIdeaCardModel } from "./idea-card-model";
import type { ForexIdeasActionView } from "./forex-ideas-view";

function fixtureModel(title: string): ForexIdeaCardModel {
  return {
    title,
    evidence: "documented",
    strategyName: "fixture strategy",
    sentence: `${title} fixture sentence`,
    figures: { risk: "US$ 50,00", reward: "US$ 100,00", rewardToRisk: "2,00" },
    levels: {
      entry: { price: "1,08500", note: "fixture entry note" },
      stop: { price: "1,07850", pips: "65,0 pips" },
      target: { price: "1,09120", pips: "62,0 pips" },
      noTargetNote: null,
    },
    size: {
      units: "10.000",
      lots: "0,10",
      margin: { required: "US$ 362,83", leverage: "30,00", sourceLabel: "ESMA default" },
    },
    costs: {
      spread: { pips: "1,0 pip", cost: "US$ 1,00", sourceLabel: "from your setting" },
      slippagePips: "0,5 pip",
      swapPerNight: null,
      swapNotModeled: false,
      timeLimitLabel: "Time limit: closes by",
      timeLimitDate: "30/12/2026",
    },
    brl: { status: "not_needed" },
    details: { indicators: [], notes: [] },
  };
}

function openEntry(
  ideaId: string,
  barsOpen = 1,
  continuingAt: string | null = null,
): ForexOpenIdeaEntry {
  return {
    ideaId,
    strategyId: "fx-trend-sma-50-200",
    pair: "EURUSD",
    barsOpen,
    model: fixtureModel(ideaId),
    continuingAt,
  };
}

function cardsView(
  cards: { ideaId: string; isNew: boolean; continuesAt?: string | null }[],
): ForexIdeasActionView {
  return {
    cards: cards.map((card) => ({
      ...card,
      strategyId: "fx-trend-sma-50-200",
      pair: "EURUSD",
      continuesAt: card.continuesAt ?? null,
      model: fixtureModel(card.ideaId),
    })),
    outcomes: [],
  };
}

describe("forexIdeaSections", () => {
  it("returns the persisted open ideas as-is when there is no click view", () => {
    const open = [openEntry("idea-1"), openEntry("idea-2")];
    expect(forexIdeaSections(open, null)).toEqual({ open, fresh: [] });
  });

  it("puts a freshly stored card under fresh when its id is not among the persisted open ideas", () => {
    const open = [openEntry("idea-1")];
    const clicked = cardsView([{ ideaId: "idea-2", isNew: true }]);
    const result = forexIdeaSections(open, clicked);
    expect(result.open).toEqual(open);
    expect(result.fresh).toEqual([
      {
        ideaId: "idea-2",
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        model: clicked.cards[0]?.model,
      },
    ]);
  });

  it("drops a fresh card once it has been folded into the persisted open ideas (no double render)", () => {
    const open = [openEntry("idea-1"), openEntry("idea-2")];
    const clicked = cardsView([{ ideaId: "idea-2", isNew: true }]);
    expect(forexIdeaSections(open, clicked).fresh).toEqual([]);
  });

  it("never shows an already-open card (isNew false) under fresh", () => {
    const open = [openEntry("idea-1")];
    const clicked = cardsView([{ ideaId: "idea-1", isNew: false }]);
    expect(forexIdeaSections(open, clicked).fresh).toEqual([]);
  });

  it("is empty on both sides with nothing open and no click", () => {
    expect(forexIdeaSections([], null)).toEqual({ open: [], fresh: [] });
  });

  it("never marks a brand new idea as continuing, even though it is already open in the DB", () => {
    // docs/adr/0090 section 8: a brand new idea is open (zero bars), not continuing a signal.
    const open = [openEntry("idea-new", 0)];
    const clicked = cardsView([{ ideaId: "idea-new", isNew: true, continuesAt: null }]);
    const result = forexIdeaSections(open, clicked);
    expect(result.open).toEqual([{ ...open[0], continuingAt: null }]);
  });

  it("marks a persisted open idea as continuing when this click's signal run named it again", () => {
    const open = [openEntry("idea-1", 3)];
    const clicked = cardsView([
      { ideaId: "idea-1", isNew: false, continuesAt: "2026-12-02T19:00:00.000Z" },
    ]);
    const result = forexIdeaSections(open, clicked);
    expect(result.open).toEqual([{ ...open[0], continuingAt: "2026-12-02T19:00:00.000Z" }]);
  });

  it("leaves a persisted open idea's continuingAt null when no click touched it", () => {
    const open = [openEntry("idea-1", 2), openEntry("idea-2", 5)];
    const clicked = cardsView([
      { ideaId: "idea-1", isNew: false, continuesAt: "2026-12-02T19:00:00.000Z" },
    ]);
    const result = forexIdeaSections(open, clicked);
    expect(result.open.find((entry) => entry.ideaId === "idea-2")?.continuingAt).toBeNull();
  });

  it("keeps the latest click's new ideas selectable (fresh) after a router.refresh() folds them into openIdeas", () => {
    const clicked = cardsView([{ ideaId: "idea-2", isNew: true }]);
    const freshIds = ["idea-2"];
    const beforeFold = [openEntry("idea-1")];
    const beforeResult = forexIdeaSections(beforeFold, clicked, freshIds);
    expect(beforeResult.fresh.map((entry) => entry.ideaId)).toEqual(["idea-2"]);
    expect(beforeResult.open.map((entry) => entry.ideaId)).toEqual(["idea-1"]);

    const afterFold = [openEntry("idea-1"), openEntry("idea-2")];
    const afterResult = forexIdeaSections(afterFold, clicked, freshIds);
    expect(afterResult.fresh.map((entry) => entry.ideaId)).toEqual(["idea-2"]);
    expect(afterResult.open.map((entry) => entry.ideaId)).toEqual(["idea-1"]);
  });

  it("never renders a selected idea twice between open and fresh", () => {
    const clicked = cardsView([{ ideaId: "idea-2", isNew: true }]);
    const freshIds = ["idea-2"];
    const afterFold = [openEntry("idea-1"), openEntry("idea-2")];
    const result = forexIdeaSections(afterFold, clicked, freshIds);
    const openIds = new Set(result.open.map((entry) => entry.ideaId));
    const freshIdsSeen = new Set(result.fresh.map((entry) => entry.ideaId));
    for (const id of freshIdsSeen) expect(openIds.has(id)).toBe(false);
  });

  it("drops a fresh id from the selection once no source has it any more (vanished idea)", () => {
    const result = forexIdeaSections([openEntry("idea-1")], null, ["idea-ghost"]);
    expect(result.fresh).toEqual([]);
  });

  it("defaults freshIds to empty, matching the previous isNew-only behaviour when unset", () => {
    const open = [openEntry("idea-1")];
    const clicked = cardsView([{ ideaId: "idea-2", isNew: true }]);
    expect(forexIdeaSections(open, clicked)).toEqual(forexIdeaSections(open, clicked, ["idea-2"]));
  });
});
