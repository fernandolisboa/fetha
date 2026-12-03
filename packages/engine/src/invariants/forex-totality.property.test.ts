import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ForexTimeframe, Instant, SessionDate } from "@fetha/contracts";
import { computeForexCalendar } from "../internal/forex/forex-calendar";
import { markForexAccount } from "../internal/forex/mark-forex-account";
import { priceForexOperation } from "../internal/forex/price-forex-operation";
import { FOREX_PROVENANCE_BASE } from "../test/forex-support";
import {
  markForexAccountInputArbitrary,
  priceForexOperationInputArbitrary,
} from "./forex-arbitraries";

const pad = (value: number, width: number) => String(value).padStart(width, "0");

// Calendar-shaped strings well past the supported range on both sides, impossible days
// included, plus arbitrary text.
const dateLike = fc
  .tuple(
    fc.integer({ min: 0, max: 9999 }),
    fc.integer({ min: 0, max: 13 }),
    fc.integer({ min: 0, max: 32 }),
  )
  .map(([year, month, day]) => `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`);
const monthDay = fc.tuple(fc.integer({ min: 0, max: 13 }), fc.integer({ min: 0, max: 32 }));

// Within one year when both ends are calendar-shaped, so a valid range stays a few hundred
// sessions long.
const calendarRangeLike: fc.Arbitrary<{ from: SessionDate; to: SessionDate }> = fc.oneof(
  fc
    .tuple(fc.integer({ min: 0, max: 9999 }), monthDay, monthDay)
    .map(([year, [fromMonth, fromDay], [toMonth, toDay]]) => ({
      from: `${pad(year, 4)}-${pad(fromMonth, 2)}-${pad(fromDay, 2)}`,
      to: `${pad(year, 4)}-${pad(toMonth, 2)}-${pad(toDay, 2)}`,
    })),
  fc.record({ from: fc.oneof(dateLike, fc.string()), to: fc.oneof(dateLike, fc.string()) }),
);
const instantLike: fc.Arbitrary<Instant> = fc.oneof(
  fc
    .tuple(dateLike, fc.integer({ min: 0, max: 25 }), fc.integer({ min: 0, max: 61 }))
    .map(([date, hour, minute]) => `${date}T${pad(hour, 2)}:${pad(minute, 2)}:00.000Z`),
  fc.string(),
);

describe("forex methods return a Result, never a throw, for any input a caller can build (ADR-0088)", () => {
  it("forexCalendar", () => {
    fc.assert(
      fc.property(
        calendarRangeLike,
        fc.constantFrom<ForexTimeframe>("60m", "240m", "D1"),
        ({ from, to }, timeframe) => {
          expect(typeof computeForexCalendar({ from, to, timeframe }).ok).toBe("boolean");
        },
      ),
      { numRuns: 300 },
    );
  }, 30_000);

  it("priceForexOperation with any `at` and any row stamps", () => {
    fc.assert(
      fc.property(
        priceForexOperationInputArbitrary,
        instantLike,
        instantLike,
        dateLike,
        (input, at, stamp, session) => {
          const quotes = input.view.quotes.map((quote) => ({ ...quote, asOf: stamp }));
          const candles = input.view.candles.map((candle) => ({ ...candle, asOf: stamp, session }));
          for (const view of [input.view, { ...input.view, quotes }, { ...input.view, candles }]) {
            const result = priceForexOperation({ ...input, at, view }, FOREX_PROVENANCE_BASE);
            expect(typeof result.ok).toBe("boolean");
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("markForexAccount with any `at` and any `openedAt`", () => {
    fc.assert(
      fc.property(markForexAccountInputArbitrary, instantLike, instantLike, (input, at, opened) => {
        const operations = input.operations.map((operation) => ({
          ...operation,
          openedAt: opened,
        }));
        for (const candidate of [
          { ...input, at },
          { ...input, operations },
        ]) {
          const result = markForexAccount(candidate, FOREX_PROVENANCE_BASE);
          expect(typeof result.ok).toBe("boolean");
        }
      }),
      { numRuns: 300 },
    );
  }, 60_000);
});
