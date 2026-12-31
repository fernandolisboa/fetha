import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import type { Fraction } from "./corporate-action-basis";
import { creditPaperFractions, type FractionClose } from "./paper-fractions";

const TICKER = "ITUB4" as Ticker;
const SESSIONS = ["2025-03-10", "2025-03-11", "2025-03-12", "2025-03-13"];

const closeOf = (session: SessionDate) => `${session}T20:00:00.000Z`;

function fraction(exDate: SessionDate, value = "0.5"): Fraction {
  return { ticker: TICKER, exDate, fraction: value as DecimalString };
}

function closes(...rows: [SessionDate, string][]) {
  return (_ticker: Ticker, exDate: SessionDate): FractionClose | null => {
    const found = rows.find(([session]) => session >= exDate);
    if (!found) return null;
    const [session, close] = found;
    return { session, asOf: closeOf(session), close: close as DecimalString };
  };
}

const NO_FACTORS = new Map<string, CorporateActionFactor[]>();

function factor(exDate: SessionDate, value: string): CorporateActionFactor {
  return {
    ticker: TICKER,
    exDate,
    asOf: `${exDate}T13:00:00.000Z`,
    factor: value as DecimalString,
  };
}

describe("creditPaperFractions (docs/adr/0091, #567)", () => {
  const exDate = SESSIONS[1] ?? "";
  const next = SESSIONS[2] ?? "";

  it("credits the fraction times the ex-date's close, on that session", () => {
    expect(
      creditPaperFractions(
        [fraction(exDate)],
        closes([exDate, "30.000000"]),
        closeOf(exDate),
        NO_FACTORS,
      ),
    ).toEqual([{ ticker: TICKER, kind: "fraction", creditedOn: exDate, amountCentavos: 1500 }]);
  });

  it("credits nothing before the close is visible", () => {
    expect(
      creditPaperFractions(
        [fraction(exDate)],
        closes([exDate, "30.000000"]),
        `${exDate}T19:59:59.999Z`,
        NO_FACTORS,
      ),
    ).toEqual([]);
  });

  it("uses the next session with trades when the ex-date has none", () => {
    expect(
      creditPaperFractions(
        [fraction(exDate)],
        closes([next, "31.000000"]),
        closeOf(next),
        NO_FACTORS,
      ),
    ).toMatchObject([{ creditedOn: next, amountCentavos: 1550 }]);
  });

  it("puts the fraction on the basis of a close that a second split precedes", () => {
    // 2:1 after the fraction's ex-date: 0.5 old shares are 1 share at the new close.
    const factors = new Map([[TICKER, [factor(next, "0.5")]]]);
    expect(
      creditPaperFractions([fraction(exDate)], closes([next, "15.000000"]), closeOf(next), factors),
    ).toMatchObject([{ amountCentavos: 1500 }]);
  });

  it("credits nothing across a factor that cannot be applied", () => {
    const factors = new Map([[TICKER, [factor(next, "0")]]]);
    expect(
      creditPaperFractions([fraction(exDate)], closes([next, "15.000000"]), closeOf(next), factors),
    ).toEqual([]);
  });

  it("credits nothing with no close", () => {
    expect(creditPaperFractions([fraction(exDate)], closes(), closeOf(next), NO_FACTORS)).toEqual(
      [],
    );
  });

  it.each([
    ["0.5", "0.010000", 1],
    ["0.25", "0.010000", 0],
    ["0.3333", "10.050000", 335],
  ])("rounds %s x %s half up to %s centavos", (value, close, expected) => {
    expect(
      creditPaperFractions(
        [fraction(exDate, value)],
        closes([exDate, close]),
        closeOf(exDate),
        NO_FACTORS,
      ),
    ).toMatchObject([{ amountCentavos: expected }]);
  });

  it("never reads a close before it is visible, and never changes a credit once it is", () => {
    const instants = SESSIONS.flatMap((session) => [`${session}T13:00:00.000Z`, closeOf(session)]);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: SESSIONS.length - 1 }),
        fc.integer({ min: 0, max: SESSIONS.length - 1 }),
        fc.integer({ min: 0, max: instants.length - 1 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (exIndex, closeIndex, atIndex, cents) => {
          const from = SESSIONS[exIndex] ?? "";
          const session = SESSIONS[Math.max(exIndex, closeIndex)] ?? "";
          const at = instants[atIndex] ?? closeOf(from);
          const lookup = closes([session, (cents / 100).toFixed(6)]);
          const read = (when: Instant) =>
            creditPaperFractions([fraction(from)], lookup, when, NO_FACTORS);

          if (new Date(at) < new Date(closeOf(session))) {
            expect(read(at)).toEqual([]);
          } else {
            expect(read(at)).toEqual(read(closeOf(session)));
            expect(read(at)).toHaveLength(1);
          }
        },
      ),
    );
  });
});
