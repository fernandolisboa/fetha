import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { adx } from "./adx";

const bar = (high: number, low: number, close: number) => ({
  high: new Decimal(high),
  low: new Decimal(low),
  close: new Decimal(close),
});

const frac = (numerator: number, denominator: number) => new Decimal(numerator).div(denominator);
const near = (actual: Decimal | null | undefined, expected: Decimal) => {
  expect(actual).toBeTruthy();
  expect(actual?.sub(expected).abs().lt("1e-15")).toBe(true);
};

describe("Wilder ADX (New Concepts in Technical Trading Systems, 1978)", () => {
  const bars = [
    bar(10, 8, 9),
    bar(11, 9, 10.5),
    bar(12, 10, 11),
    bar(11.5, 9.5, 10),
    bar(12.5, 10.5, 12),
    bar(13, 11, 11.5),
    bar(12, 10, 10.5),
    bar(13, 11, 12.5),
  ];

  it("reproduces a hand-computed length-3 series, first value at index 2 * length - 1", () => {
    const result = adx(bars, 3);

    const tr = [2, 2, 2, 2.5, 2, 2, 2.5];
    const plusDm = [1, 1, 0, 1, 0.5, 0, 1];
    const minusDm = [0, 0, 0.5, 0, 0, 1, 0];
    expect(tr).toHaveLength(plusDm.length);
    expect(minusDm).toHaveLength(plusDm.length);

    const tr3 = frac(2 + 2 + 2, 3);
    const plus3 = frac(1 + 1 + 0, 3);
    const minus3 = frac(0 + 0 + 0.5, 3);
    const tr4 = tr3.mul(2).add(2.5).div(3);
    const plus4 = plus3.mul(2).add(1).div(3);
    const minus4 = minus3.mul(2).add(0).div(3);
    const tr5 = tr4.mul(2).add(2).div(3);
    const plus5 = plus4.mul(2).add(0.5).div(3);
    const minus5 = minus4.mul(2).add(0).div(3);
    const plus6 = plus5.mul(2).add(0).div(3);
    const minus6 = minus5.mul(2).add(1).div(3);
    const plus7 = plus6.mul(2).add(1).div(3);
    const minus7 = minus6.mul(2).add(0).div(3);
    const tr6 = tr5.mul(2).add(2).div(3);
    const tr7 = tr6.mul(2).add(2.5).div(3);

    const dx = (p: Decimal, m: Decimal, t: Decimal) => {
      const plusDi = new Decimal(100).mul(p).div(t);
      const minusDi = new Decimal(100).mul(m).div(t);
      return new Decimal(100).mul(plusDi.sub(minusDi).abs()).div(plusDi.add(minusDi));
    };
    const dx3 = dx(plus3, minus3, tr3);
    const dx4 = dx(plus4, minus4, tr4);
    const dx5 = dx(plus5, minus5, tr5);
    const dx6 = dx(plus6, minus6, tr6);
    const dx7 = dx(plus7, minus7, tr7);
    near(dx3, new Decimal(60));
    near(dx4, new Decimal(75));

    const adx5 = dx3.add(dx4).add(dx5).div(3);
    const adx6 = adx5.mul(2).add(dx6).div(3);
    const adx7 = adx6.mul(2).add(dx7).div(3);

    for (let i = 0; i < 5; i += 1) expect(result[i]).toBeNull();
    near(result[5], adx5);
    near(result[6], adx6);
    near(result[7], adx7);
  });

  it("is all null when the series has fewer than 2 * length bars", () => {
    expect(adx(bars, 5).every((v) => v === null)).toBe(true);
    expect(
      adx(bars, 4)
        .slice(0, 7)
        .every((v) => v === null),
    ).toBe(true);
    expect(adx(bars, 4)[7]).not.toBeNull();
  });

  it("is 0 on a flat series", () => {
    const flat = Array.from({ length: 8 }, () => bar(5, 5, 5));
    const result = adx(flat, 3);
    expect(result[4]).toBeNull();
    expect(result[5]?.toString()).toBe("0");
    expect(result[7]?.toString()).toBe("0");
  });

  it("is 100 on a one-directional run with no down moves", () => {
    const rising = Array.from({ length: 8 }, (_, i) => bar(11 + i, 10 + i, 10.5 + i));
    expect(adx(rising, 3)[7]?.toString()).toBe("100");
  });
});
