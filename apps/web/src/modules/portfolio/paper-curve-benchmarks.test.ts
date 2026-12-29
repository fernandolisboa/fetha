import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { DecimalString } from "@fetha/contracts";

import { cdiBenchmark, drawdowns, ibovBenchmark } from "./paper-curve-benchmarks";

const rate = (value: string) => value as DecimalString;

describe("cdiBenchmark (docs/adr/0092 'Benchmarks')", () => {
  const day = (value: string) => [rate(value)];

  it("compounds a constant annual rate over 252 bank days into exactly one year of CDI", () => {
    const accruals = Array.from({ length: 253 }, () => day("0.1065"));
    const curve = cdiBenchmark(1_000_000, accruals);
    expect(curve).toHaveLength(253);
    expect(curve?.[0]).toBe(1_000_000);
    expect(curve?.[252]).toBe(1_106_500);
  });

  it("accrues into each session its own rates, the first session none", () => {
    // 1 000 000,00 centavos; then × 1.1065^(1/252), then × 1.15^(1/252):
    // 1.1065^(1/252) = 1.000401675..., 1.15^(1/252) = 1.000554765...
    const curve = cdiBenchmark(100_000_000, [day("0.50"), day("0.1065"), day("0.15")]);
    expect(curve).toEqual([100_000_000, 100_040_168, 100_095_666]);
  });

  it("compounds two rates into one session like two sessions of one", () => {
    const curve = cdiBenchmark(100_000_000, [null, [rate("0.1065"), rate("0.15")]]);
    expect(curve).toEqual([100_000_000, 100_095_666]);
  });

  it("is absent when a session lacks a rate: a gap would understate it silently", () => {
    expect(cdiBenchmark(1_000_000, [day("0.1"), null, day("0.1")])).toBeNull();
  });

  it("ignores the first session's own rate", () => {
    expect(cdiBenchmark(1_000_000, [null, day("0.1")])).not.toBeNull();
  });
});

describe("ibovBenchmark (docs/adr/0092 'Benchmarks')", () => {
  it("scales the first-session equity by IBOV11's close over its first-session close", () => {
    expect(
      ibovBenchmark(1_000_000, [rate("120000.00"), rate("126000.00"), rate("114000.00")]),
    ).toEqual([1_000_000, 1_050_000, 950_000]);
  });

  it("rounds half up to the centavo", () => {
    expect(ibovBenchmark(1, [rate("2"), rate("3")])).toEqual([1, 2]);
  });

  it("is absent without a first-session close, and carries a missing close forward", () => {
    expect(ibovBenchmark(1_000_000, [null, rate("100")])).toBeNull();
    expect(ibovBenchmark(1_000_000, [rate("100"), null, rate("110")])).toEqual([
      1_000_000, 1_000_000, 1_100_000,
    ]);
  });
});

describe("drawdowns", () => {
  it("is the fraction below the running peak, at six decimals, like the backtest's", () => {
    expect(drawdowns([100, 120, 90, 130, 117])).toEqual([
      "0.000000",
      "0.000000",
      "0.250000",
      "0.000000",
      "0.100000",
    ]);
  });

  it("is zero while the peak is not positive", () => {
    expect(drawdowns([0, -10])).toEqual(["0.000000", "0.000000"]);
  });

  it("is never negative and is zero at every new peak", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 1_000_000_000 }), { minLength: 1 }), (xs) => {
        const result = drawdowns(xs);
        let peak = 0;
        xs.forEach((x, index) => {
          expect(Number(result[index])).toBeGreaterThanOrEqual(0);
          if (x >= peak) expect(result[index]).toBe("0.000000");
          peak = Math.max(peak, x);
        });
      }),
    );
  });
});
