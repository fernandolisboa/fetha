import Decimal from "decimal.js";
import fc from "fast-check";
import type { DecimalString } from "@fetha/contracts";
import { describe, expect, it } from "vitest";
import { FOREX_PROVENANCE_BASE } from "../test/forex-support";
import type {
  ForexAccountValuation,
  ForexConversionStep,
  ForexOperationPricing,
  IndicatorsInput,
  MarketView,
  Result,
} from "../api";
import { defaultPipSizeOf } from "../internal/forex/currency";
import { computeIndicators } from "../internal/indicators-computation";
import { markForexAccount } from "../internal/forex/mark-forex-account";
import { priceForexOperation } from "../internal/forex/price-forex-operation";
import { assertDefined } from "../internal/invariant";
import {
  PAIR_NAMES,
  atHourArbitrary,
  forexViewArbitrary,
  futureRowsArbitrary,
  instantAtHour,
  markForexAccountInputArbitrary,
  priceForexOperationInputArbitrary,
} from "./forex-arbitraries";

const shuffle = <T>(rows: readonly T[], seed: number): T[] => {
  const copy = [...rows];
  let s = seed;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    const a = assertDefined(copy[i], "shuffle: index out of bounds");
    copy[i] = assertDefined(copy[j], "shuffle: index out of bounds");
    copy[j] = a;
  }
  return copy;
};

function withoutTruncation<T extends { provenance: { truncated: unknown } }>(
  result: Result<T>,
): unknown {
  if (!result.ok) return result;
  return { ...result.value, provenance: { ...result.value.provenance, truncated: null } };
}

function appended(view: MarketView, rows: Pick<MarketView, "candles" | "quotes">): MarketView {
  return {
    ...view,
    candles: [...view.candles, ...rows.candles],
    quotes: [...view.quotes, ...rows.quotes],
  };
}

const methods = [
  {
    name: "priceForexOperation",
    arbitrary: priceForexOperationInputArbitrary,
    run: priceForexOperation,
  },
  { name: "markForexAccount", arbitrary: markForexAccountInputArbitrary, run: markForexAccount },
] as const;

describe("forex view-reading methods keep the frozen invariants (ADR-0013, ADR-0088)", () => {
  it("I1 future-blind: priceForexOperation ignores rows after `at`, reporting them as truncated", () => {
    fc.assert(
      fc.property(priceForexOperationInputArbitrary, futureRowsArbitrary, (input, future) => {
        const base = priceForexOperation(input, FOREX_PROVENANCE_BASE);
        const later = priceForexOperation(
          { ...input, view: appended(input.view, future) },
          FOREX_PROVENANCE_BASE,
        );
        expect(withoutTruncation(later)).toEqual(withoutTruncation(base));
        if (later.ok && future.candles.length + future.quotes.length > 0) {
          expect(later.value.provenance.truncated.length).toBeGreaterThan(0);
        }
      }),
    );
  });

  it("I1 future-blind: markForexAccount ignores rows after `at`, swap bookings included", () => {
    fc.assert(
      fc.property(markForexAccountInputArbitrary, futureRowsArbitrary, (input, future) => {
        const base = markForexAccount(input, FOREX_PROVENANCE_BASE);
        const later = markForexAccount(
          { ...input, view: appended(input.view, future) },
          FOREX_PROVENANCE_BASE,
        );
        expect(withoutTruncation(later)).toEqual(withoutTruncation(base));
      }),
    );
  });

  for (const method of methods) {
    it(`I3 order-invariance: any permutation of the view's candles and quotes leaves ${method.name} deep-equal`, () => {
      fc.assert(
        fc.property(
          method.arbitrary as fc.Arbitrary<never>,
          fc.integer({ min: 0, max: 1_000_000 }),
          (input: { view: MarketView }, seed) => {
            const shuffled = {
              ...input,
              view: {
                ...input.view,
                candles: shuffle(input.view.candles, seed),
                quotes: shuffle(input.view.quotes, seed + 1),
              },
            };
            expect(method.run(shuffled as never, FOREX_PROVENANCE_BASE)).toEqual(
              method.run(input as never, FOREX_PROVENANCE_BASE),
            );
          },
        ),
      );
    });

    it(`I4 determinism: ${method.name} on identical inputs round-tripped through JSON is byte-identical`, () => {
      fc.assert(
        fc.property(method.arbitrary as fc.Arbitrary<never>, (input: unknown) => {
          const first = method.run(input as never, FOREX_PROVENANCE_BASE);
          const second = method.run(
            JSON.parse(JSON.stringify(input)) as never,
            FOREX_PROVENANCE_BASE,
          );
          expect(JSON.stringify(second)).toBe(JSON.stringify(first));
        }),
      );
    });
  }
});

// I5 for forex (ADR-0088 section 3): integer minor units; prices at the pipette scale or their
// own when finer; pips at 1 and lots at 2 or finer; leverage at 2; every other ratio at 6.
function isCanonicalAtLeast(value: string, scale: number): boolean {
  const decimal = new Decimal(value);
  const decimals = value.includes(".") ? (value.split(".")[1] ?? "").length : 0;
  return (
    /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value) &&
    value !== "-0" &&
    !/^-0(\.0+)?$/.test(value) &&
    decimals === Math.max(scale, decimal.decimalPlaces())
  );
}

function isExactlyAt(value: string, scale: number): boolean {
  return isCanonicalAtLeast(value, scale) && (value.split(".")[1] ?? "").length === scale;
}

function pipetteScale(pipSize: string): number {
  return new Decimal(pipSize).decimalPlaces() + 1;
}

function checkMoney(money: { minorUnits: number } | null): void {
  if (money)
    expect(Number.isSafeInteger(money.minorUnits) && !Object.is(money.minorUnits, -0)).toBe(true);
}

function checkSteps(
  steps: readonly ForexConversionStep[],
  ownPair: string,
  ownPipSize: string,
): void {
  for (const step of steps) {
    const pipSize = step.pair === ownPair ? ownPipSize : defaultPipSizeOf(step.pair).toString();
    expect(isCanonicalAtLeast(step.price, pipetteScale(pipSize))).toBe(true);
  }
}

function checkPricing(pricing: ForexOperationPricing): void {
  const pipette = pipetteScale(pricing.pipSize);
  for (const price of [pricing.entry, pricing.stop, pricing.target]) {
    if (price !== null) expect(isCanonicalAtLeast(price, pipette)).toBe(true);
  }
  for (const pips of [pricing.stopPips, pricing.targetPips, pricing.spread?.pips ?? null]) {
    if (pips !== null) expect(isCanonicalAtLeast(pips, 1)).toBe(true);
  }
  expect(isCanonicalAtLeast(pricing.lots, 2)).toBe(true);
  expect(isExactlyAt(pricing.margin.leverage, 2)).toBe(true);
  expect(isExactlyAt(pricing.margin.rate, 6)).toBe(true);
  if (pricing.rewardToRisk !== null) expect(isExactlyAt(pricing.rewardToRisk, 6)).toBe(true);
  if (pricing.sizing) expect(isExactlyAt(pricing.sizing.fraction, 6)).toBe(true);
  expect(Number.isSafeInteger(pricing.units)).toBe(true);
  for (const money of [
    pricing.pipValue,
    pricing.notional,
    pricing.margin.required,
    pricing.spread?.cost ?? null,
    pricing.swapPerNight,
    pricing.risk,
    pricing.reward,
    pricing.sizing?.capital ?? null,
  ]) {
    checkMoney(money);
  }
  checkSteps(pricing.conversion, pricing.pair, pricing.pipSize);
}

function checkValuation(valuation: ForexAccountValuation): void {
  for (const op of valuation.operations) {
    const pipSize = defaultPipSizeOf(op.pair).toString();
    const pipette = pipetteScale(pipSize);
    for (const price of [op.entry, op.price]) {
      if (price !== null) expect(isCanonicalAtLeast(price, pipette)).toBe(true);
    }
    if (op.pips !== null) expect(isCanonicalAtLeast(op.pips, 1)).toBe(true);
    expect(isCanonicalAtLeast(op.lots, 2)).toBe(true);
    if (op.margin) {
      expect(isExactlyAt(op.margin.leverage, 2)).toBe(true);
      expect(isExactlyAt(op.margin.rate, 6)).toBe(true);
    }
    if (op.swap) expect(Number.isInteger(op.swap.nights)).toBe(true);
    for (const money of [
      op.pipValue,
      op.notional,
      op.margin?.required ?? null,
      op.pricePnl,
      op.swap?.amount ?? null,
      op.unrealizedPnl,
    ]) {
      checkMoney(money);
    }
    checkSteps(op.conversion, op.pair, pipSize);
  }
  const { totals } = valuation;
  for (const money of [
    totals.cash,
    totals.unrealizedPnl,
    totals.equity,
    totals.usedMargin,
    totals.freeMargin,
  ]) {
    checkMoney(money);
  }
  if (totals.marginLevel !== null) expect(isExactlyAt(totals.marginLevel, 6)).toBe(true);
  expect(isExactlyAt(valuation.stopOutLevel, 6)).toBe(true);
}

describe("I5 numeric discipline for the forex view-reading methods (ADR-0088 section 3)", () => {
  it("priceForexOperation: integer minor units, canonical decimals at the forex scales, JSON identity", () => {
    fc.assert(
      fc.property(priceForexOperationInputArbitrary, (input) => {
        const result = priceForexOperation(input, FOREX_PROVENANCE_BASE);
        if (!result.ok) return;
        checkPricing(result.value);
        expect(JSON.parse(JSON.stringify(result.value))).toEqual(result.value);
      }),
    );
  });

  it("markForexAccount: integer minor units, canonical decimals at the forex scales, JSON identity", () => {
    fc.assert(
      fc.property(markForexAccountInputArbitrary, (input) => {
        const result = markForexAccount(input, FOREX_PROVENANCE_BASE);
        if (!result.ok) return;
        checkValuation(result.value);
        expect(JSON.parse(JSON.stringify(result.value))).toEqual(result.value);
      }),
    );
  });

  it("the arbitraries reach successful artifacts, so the checks above are not vacuous", () => {
    const priced = fc
      .sample(priceForexOperationInputArbitrary, { numRuns: 200, seed: 413 })
      .filter((input) => priceForexOperation(input, FOREX_PROVENANCE_BASE).ok);
    const marked = fc
      .sample(markForexAccountInputArbitrary, { numRuns: 200, seed: 413 })
      .map((input) => markForexAccount(input, FOREX_PROVENANCE_BASE))
      .filter((result) => result.ok && result.value.operations.some((op) => op.pricePnl !== null));
    expect(priced.length).toBeGreaterThan(50);
    expect(marked.length).toBeGreaterThan(20);
  });
});

const indicatorsInputArbitrary: fc.Arbitrary<IndicatorsInput> = fc
  .record({
    view: forexViewArbitrary,
    pair: fc.constantFrom(...PAIR_NAMES),
    timeframe: fc.constantFrom("D1" as const, "60m" as const),
    atHour: atHourArbitrary,
    length: fc.integer({ min: 2, max: 6 }),
  })
  .map((r) => ({
    view: r.view,
    ticker: r.pair,
    timeframe: r.timeframe,
    at: instantAtHour(r.atHour),
    instrument: { pair: r.pair },
    indicators: [
      { kind: "sma" as const, length: r.length },
      { kind: "ema" as const, length: r.length },
      { kind: "atr" as const, length: r.length },
      { kind: "donchian_high" as const, length: r.length },
      { kind: "donchian_low" as const, length: r.length },
      { kind: "bollinger_upper" as const, length: r.length, deviations: "2" as DecimalString },
      { kind: "bollinger_lower" as const, length: r.length, deviations: "2" as DecimalString },
      { kind: "rsi" as const, length: r.length },
      { kind: "adx" as const, length: r.length },
    ],
  }));

describe("I5 numeric discipline for forex indicators (ADR-0089)", () => {
  it("indicators with an instrument: price-unit outputs at the pipette scale, ratios at RATIO_SCALE, JSON identity", () => {
    fc.assert(
      fc.property(indicatorsInputArbitrary, (input) => {
        const result = computeIndicators(input);
        if (!result.ok) return;
        const pipette = pipetteScale(defaultPipSizeOf(input.ticker).toString());
        for (const { indicator, values } of result.value.series) {
          const ratio = indicator.kind === "rsi" || indicator.kind === "adx";
          for (const value of values) {
            if (value !== null) expect(isExactlyAt(value, ratio ? 6 : pipette)).toBe(true);
          }
        }
        expect(JSON.parse(JSON.stringify(result.value))).toEqual(result.value);
      }),
    );
  });

  it("the arbitrary reaches successful artifacts with computed values, so the check above is not vacuous", () => {
    const computed = fc
      .sample(indicatorsInputArbitrary, { numRuns: 200, seed: 413 })
      .map((input) => computeIndicators(input))
      .filter((r) => r.ok && r.value.series.some((s) => s.values.some((v) => v !== null)));
    expect(computed.length).toBeGreaterThan(20);
  });
});
