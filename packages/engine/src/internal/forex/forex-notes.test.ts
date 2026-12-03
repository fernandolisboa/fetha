import { describe, expect, it } from "vitest";
import {
  orderedNotes,
  rolledUpNotes,
  SPREAD_NOT_MODELED_NOTE,
  stalePriceNote,
  SWAP_NOT_MODELED_NOTE,
} from "./forex-notes";

describe("forex notes (ADR-0088 sections 5 and 6)", () => {
  it("names the pair and the session of a stale reading", () => {
    expect(stalePriceNote("EURUSD", "2024-07-01")).toEqual({
      code: "stale_price",
      message: "EURUSD: priced from session 2024-07-01, and a later forex session has closed since",
    });
  });

  it("orders notes by noteCodes and drops exact repeats", () => {
    const stale = stalePriceNote("EURUSD", "2024-07-01");
    const noPrice = { code: "no_market_price", message: "x" } as const;
    expect(
      orderedNotes([SWAP_NOT_MODELED_NOTE, stale, SPREAD_NOT_MODELED_NOTE, noPrice, stale]),
    ).toEqual([noPrice, stale, SPREAD_NOT_MODELED_NOTE, SWAP_NOT_MODELED_NOTE]);
  });

  it("rolls one note per distinct code up from the operations, in noteCodes order", () => {
    const rolled = rolledUpNotes([
      { id: "a", notes: [SWAP_NOT_MODELED_NOTE, stalePriceNote("EURUSD", "2024-07-01")] },
      { id: "b", notes: [SWAP_NOT_MODELED_NOTE] },
      { id: "c", notes: [] },
    ]);
    expect(rolled).toEqual([
      { code: "stale_price", message: "operation a carries stale_price; see its own notes" },
      {
        code: "swap_not_modeled",
        message: "operations a, b carry swap_not_modeled; see their own notes",
      },
    ]);
  });
});
