import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { adx } from "../internal/indicators/adx";
import { bollingerLower, bollingerUpper } from "../internal/indicators/bollinger";
import { donchianHigh, donchianLow } from "../internal/indicators/donchian";
import { sma } from "../internal/indicators/sma";

const cents = fc.integer({ min: 1, max: 1_000_000 });

const barsArbitrary = fc
  .array(fc.record({ low: cents, spread: fc.integer({ min: 0, max: 5_000 }), pos: fc.nat(100) }), {
    minLength: 1,
    maxLength: 40,
  })
  .map((rows) =>
    rows.map(({ low, spread, pos }) => ({
      high: new Decimal(low + spread).div(100),
      low: new Decimal(low).div(100),
      close: new Decimal(low).add(new Decimal(spread).mul(pos).div(100)).div(100),
    })),
  );

const closesArbitrary = fc
  .array(cents, { minLength: 1, maxLength: 40 })
  .map((values) => values.map((v) => new Decimal(v).div(100)));

const lengthArbitrary = fc.integer({ min: 1, max: 12 });

describe("Donchian channel properties", () => {
  it("high is at least every high of the window and equals one of them; low mirrors it", () => {
    fc.assert(
      fc.property(barsArbitrary, lengthArbitrary, (bars, length) => {
        const highs = donchianHigh(bars, length);
        const lows = donchianLow(bars, length);
        bars.forEach((_, i) => {
          const high = highs[i];
          const low = lows[i];
          if (i < length) {
            expect(high).toBeNull();
            expect(low).toBeNull();
            return;
          }
          const window = bars.slice(i - length, i);
          expect(high && window.every((b) => high.gte(b.high))).toBe(true);
          expect(high && window.some((b) => high.eq(b.high))).toBe(true);
          expect(low && window.every((b) => low.lte(b.low))).toBe(true);
          expect(low && window.some((b) => low.eq(b.low))).toBe(true);
        });
      }),
    );
  });

  it("is unaffected by the current bar", () => {
    fc.assert(
      fc.property(
        barsArbitrary,
        lengthArbitrary,
        fc.integer({ min: 1, max: 2_000_000 }),
        (bars, length, replacement) => {
          const last = bars.length - 1;
          const value = new Decimal(replacement).div(100);
          const altered = bars.map((b, i) =>
            i === last ? { high: value, low: value.div(2), close: value } : b,
          );
          expect(donchianHigh(altered, length)[last]?.toString()).toBe(
            donchianHigh(bars, length)[last]?.toString(),
          );
          expect(donchianLow(altered, length)[last]?.toString()).toBe(
            donchianLow(bars, length)[last]?.toString(),
          );
        },
      ),
    );
  });
});

describe("Bollinger band properties", () => {
  const deviationsArbitrary = fc.integer({ min: 1, max: 500 }).map((n) => new Decimal(n).div(100));
  const tolerance = new Decimal("1e-12");

  it("keeps upper >= SMA >= lower, symmetric about the SMA within Decimal precision", () => {
    fc.assert(
      fc.property(
        closesArbitrary,
        fc.integer({ min: 2, max: 12 }),
        deviationsArbitrary,
        (closes, length, k) => {
          const upper = bollingerUpper(closes, length, k);
          const lower = bollingerLower(closes, length, k);
          const middle = sma(closes, length);
          closes.forEach((_, i) => {
            const u = upper[i];
            const l = lower[i];
            const m = middle[i];
            if (m === null || m === undefined) {
              expect(u ?? null).toBeNull();
              expect(l ?? null).toBeNull();
              return;
            }
            expect(u && u.gte(m)).toBe(true);
            expect(l && l.lte(m)).toBe(true);
            expect(u && l && u.sub(m).sub(m.sub(l)).abs().lt(tolerance)).toBe(true);
          });
        },
      ),
    );
  });

  it("puts all three on the price over a flat window", () => {
    fc.assert(
      fc.property(
        cents,
        fc.integer({ min: 2, max: 12 }),
        deviationsArbitrary,
        (cent, length, k) => {
          const price = new Decimal(cent).div(100);
          const closes = Array.from({ length: length + 3 }, () => price);
          const last = closes.length - 1;
          expect(bollingerUpper(closes, length, k)[last]?.eq(price)).toBe(true);
          expect(bollingerLower(closes, length, k)[last]?.eq(price)).toBe(true);
          expect(sma(closes, length)[last]?.eq(price)).toBe(true);
        },
      ),
    );
  });
});

describe("ADX properties", () => {
  it("stays within 0..100 wherever it has a reading", () => {
    fc.assert(
      fc.property(barsArbitrary, lengthArbitrary, (bars, length) => {
        adx(bars, length).forEach((value) => {
          if (value === null) return;
          expect(value.gte(0)).toBe(true);
          expect(value.lte(100)).toBe(true);
        });
      }),
    );
  });

  it("is 0 on a flat series", () => {
    fc.assert(
      fc.property(cents, lengthArbitrary, (cent, length) => {
        const price = new Decimal(cent).div(100);
        const bars = Array.from({ length: 3 * length }, () => ({
          high: price,
          low: price,
          close: price,
        }));
        const readings = adx(bars, length).filter((v) => v !== null);
        expect(readings.length).toBeGreaterThan(0);
        expect(readings.every((v) => v.isZero())).toBe(true);
      }),
    );
  });
});
