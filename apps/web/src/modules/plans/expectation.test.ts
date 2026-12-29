import { describe, expect, it } from "vitest";

import { cardsForAnswer } from "./expectation";

const cards = [
  { id: "a", expectedMove: "up" },
  { id: "b", expectedMove: "down" },
  { id: "c", expectedMove: "sideways" },
  { id: "d", expectedMove: "big_move" },
] as const;

const ids = (answer: Parameters<typeof cardsForAnswer>[1]) =>
  cardsForAnswer(cards, answer).map((card) => card.id);

describe("cardsForAnswer", () => {
  it("keeps the recipes of the chosen move", () => {
    expect(ids("up")).toEqual(["a"]);
    expect(ids("big_move")).toEqual(["d"]);
  });

  it("lists every recipe for 'não sei'", () => {
    expect(ids("unsure")).toEqual(["a", "b", "c", "d"]);
  });
});
