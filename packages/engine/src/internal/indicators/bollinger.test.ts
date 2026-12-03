import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { bollingerLower, bollingerUpper } from "./bollinger";

const decimals = (values: number[]) => values.map((n) => new Decimal(n));
const strings = (values: (Decimal | null)[]) => values.map((v) => v?.toString() ?? null);

describe("Bollinger bands: SMA plus or minus k population standard deviations", () => {
  it("matches the textbook population example (2,4,4,4,5,5,7,9: mean 5, sigma 2)", () => {
    const closes = decimals([2, 4, 4, 4, 5, 5, 7, 9]);
    const mean = new Decimal(2 + 4 + 4 + 4 + 5 + 5 + 7 + 9).div(8);
    const squares = [2, 4, 4, 4, 5, 5, 7, 9].map((c) => new Decimal(c).sub(mean).pow(2));
    const sigma = squares
      .reduce((a, b) => a.add(b))
      .div(8)
      .sqrt();
    expect(mean.toString()).toBe("5");
    expect(sigma.toString()).toBe("2");
    const k = new Decimal("1.5");
    const upper = bollingerUpper(closes, 8, k);
    const lower = bollingerLower(closes, 8, k);
    expect(upper[7]?.toString()).toBe(mean.add(k.mul(sigma)).toString());
    expect(lower[7]?.toString()).toBe(mean.sub(k.mul(sigma)).toString());
    expect(upper[7]?.toString()).toBe("8");
    expect(lower[7]?.toString()).toBe("2");
  });

  it("slides the window with the current close included and is null before length closes", () => {
    const closes = decimals([1, 2, 3, 6]);
    const k = new Decimal(2);
    const sigma123 = new Decimal(2).div(3).sqrt();
    const mean236 = new Decimal(11).div(3);
    const sigma236 = new Decimal(2)
      .sub(mean236)
      .pow(2)
      .add(new Decimal(3).sub(mean236).pow(2))
      .add(new Decimal(6).sub(mean236).pow(2))
      .div(3)
      .sqrt();
    const upper = bollingerUpper(closes, 3, k);
    const lower = bollingerLower(closes, 3, k);
    expect(strings(upper.slice(0, 2))).toEqual([null, null]);
    expect(strings(lower.slice(0, 2))).toEqual([null, null]);
    expect(upper[2]?.toString()).toBe(new Decimal(2).add(k.mul(sigma123)).toString());
    expect(lower[2]?.toString()).toBe(new Decimal(2).sub(k.mul(sigma123)).toString());
    expect(upper[3]?.toString()).toBe(mean236.add(k.mul(sigma236)).toString());
    expect(lower[3]?.toString()).toBe(mean236.sub(k.mul(sigma236)).toString());
  });

  it("is all null when length exceeds the series and reads once with exactly length closes", () => {
    const closes = decimals([1, 2, 3]);
    const k = new Decimal(2);
    expect(bollingerUpper(closes, 4, k).every((v) => v === null)).toBe(true);
    expect(bollingerLower(closes, 4, k).every((v) => v === null)).toBe(true);
    expect(strings(bollingerUpper(closes, 3, k)).map((v) => v === null)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("collapses both bands onto the price for a flat series", () => {
    const closes = decimals([1.1, 1.1, 1.1, 1.1]);
    const k = new Decimal(3);
    expect(bollingerUpper(closes, 3, k)[3]?.toString()).toBe("1.1");
    expect(bollingerLower(closes, 3, k)[3]?.toString()).toBe("1.1");
  });
});
