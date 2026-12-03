import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { decimalString } from "../../test/support";
import { instrument } from "../../test/forex-support";
import {
  favourablePips,
  marginLeverage,
  marginRate,
  marginRequired,
  notionalAmount,
  pipValueAmount,
  priceMoveAmount,
  resolveMarginBasis,
  rewardAmount,
  riskAmount,
  rolloverNightsFor,
  spreadCostAmount,
  swapNightAmount,
  unitsByRisk,
} from "./position-math";

const d = (value: string | number): Decimal => new Decimal(value);
const same = { numerator: d(1), denominator: d(1) };

describe("forex position math (ADR-0088 section 6)", () => {
  // OANDA, "What is a pip": one pip on 100,000 EUR/USD is USD 10.
  it("prices a pip as units x pip size x conversion", () => {
    expect(pipValueAmount(d(100000), d("0.0001"), same)).toEqual(d(10));
  });

  // ADR-0088 section 5: multiplications first and one division last, so a pair based on the
  // account currency gives back its units with no rounded reciprocal in between.
  it("values a pair based on the account currency at exactly its units", () => {
    const ratio = { numerator: d(1), denominator: d("0.85028") };
    expect(notionalAmount(d(75000), d("0.85028"), ratio)).toEqual(d(75000));
  });

  it("values the notional as units x price x conversion", () => {
    expect(notionalAmount(d(100000), d("1.1"), same)).toEqual(d(110000));
  });

  it("signs the price move by side and reads the favourable move in pips", () => {
    expect(priceMoveAmount("buy", d("1.0782"), d("1.0781"), d(1000000), same)).toEqual(d(-100));
    expect(priceMoveAmount("sell", d("1.0782"), d("1.0781"), d(1000000), same)).toEqual(d(100));
    expect(favourablePips("buy", d("1.0782"), d("1.0781"), d("0.0001"))).toEqual(d(-1));
    expect(favourablePips("sell", d("1.0782"), d("1.0781"), d("0.0001"))).toEqual(d(1));
  });

  it("resolves the instrument's margin rule before the ESMA default", () => {
    expect(resolveMarginBasis(instrument("EURUSD"))).toEqual({
      kind: "leverage",
      ratio: d(30),
      source: "esma_default",
    });
    expect(resolveMarginBasis(instrument("AUDUSD"))).toEqual({
      kind: "leverage",
      ratio: d(20),
      source: "esma_default",
    });
    expect(
      resolveMarginBasis(
        instrument("EURUSD", { margin: { kind: "leverage", ratio: decimalString("50") } }),
      ),
    ).toEqual({ kind: "leverage", ratio: d(50), source: "leverage" });
    expect(
      resolveMarginBasis(
        instrument("EURGBP", { margin: { kind: "rate", rate: decimalString("0.0333333") } }),
      ),
    ).toEqual({ kind: "rate", rate: d("0.0333333"), source: "rate" });
  });

  it("divides by a leverage as given, never through a rounded reciprocal", () => {
    const basis = { kind: "leverage", ratio: d(30) } as const;
    expect(marginRequired(d(110000), basis)).toEqual(d(110000).div(30));
    expect(marginRate(basis)).toEqual(d(1).div(30));
    expect(marginLeverage(basis)).toEqual(d(30));
    const rate = { kind: "rate", rate: d("0.05") } as const;
    expect(marginRequired(d(1000), rate)).toEqual(d(50));
    expect(marginLeverage(rate)).toEqual(d(20));
    expect(marginRate(rate)).toEqual(d("0.05"));
  });

  it("charges the whole spread against both the risk and the reward", () => {
    expect(riskAmount(d("1.1"), d("1.097"), d("0.0001"), d(1000), same)).toEqual(d("3.1"));
    expect(rewardAmount(d("1.1"), d("1.106"), d("0.0001"), d(1000), same)).toEqual(d("5.9"));
    expect(rewardAmount(d("1.1"), d("1.1001"), d("0.0002"), d(1000), same)).toEqual(d("-0.1"));
    expect(spreadCostAmount(d("0.0001"), d(100000), same)).toEqual(d(10));
  });

  // OANDA financing example: 200,000 units at -2.68% a year, rate to the account 1.5203.
  it("books one night of an annual rate as units x price x rate / 365 x conversion", () => {
    const swap = {
      kind: "annual_rate",
      long: decimalString("-0.0268"),
      short: decimalString("0.01"),
    } as const;
    expect(
      swapNightAmount(swap, "buy", d(200000), d("1.5203"), d("0.0001"), same).toDecimalPlaces(4),
    ).toEqual(d("-22.3255"));
    expect(swapNightAmount(swap, "sell", d(365), d(1), d("0.0001"), same)).toEqual(d("0.01"));
  });

  // Dukascopy rollover example: a long charged 0.71 pips, a short credited 0.63 pips a night.
  it("books one night of a pips rate as units x pip size x pips x conversion", () => {
    const swap = {
      kind: "pips_per_night",
      long: decimalString("-0.71"),
      short: decimalString("0.63"),
    } as const;
    expect(swapNightAmount(swap, "buy", d(100000), d("1.1"), d("0.0001"), same)).toEqual(d("-7.1"));
    expect(swapNightAmount(swap, "sell", d(100000), d("1.1"), d("0.0001"), same)).toEqual(d("6.3"));
  });

  it("counts one night a rollover, three on Wednesday, unless the instrument says otherwise", () => {
    expect(rolloverNightsFor(undefined, "tuesday")).toBe(1);
    expect(rolloverNightsFor(undefined, "wednesday")).toBe(3);
    const custom = { monday: 1, tuesday: 1, wednesday: 1, thursday: 3, friday: 0 };
    expect(rolloverNightsFor(custom, "thursday")).toBe(3);
    expect(rolloverNightsFor(custom, "friday")).toBe(0);
  });

  const perUnit = (cost: Decimal) => (units: Decimal) => units.times(cost);

  // Hand-computed from ADR-0088 section 6: budget 100 / (0.0030 a unit) = 33,333 units, floored
  // to 33 steps of 1,000; the margin bound 10,000 / (1.1 / 30) = 272 steps is not binding.
  it("sizes by risk in steps of the minimum trade size, bounded by the margin", () => {
    expect(
      unitsByRisk({
        budget: d(100),
        riskOf: perUnit(d("0.003")),
        capital: d(10000),
        marginOf: perUnit(d("1.1").div(30)),
        step: d(1000),
      }),
    ).toEqual({ units: d(33000), limitedBy: "risk" });
    expect(
      unitsByRisk({
        budget: d(100),
        riskOf: perUnit(d("0.003")),
        capital: d(10000),
        marginOf: perUnit(d("1.1")),
        step: d(1000),
      }),
    ).toEqual({ units: d(9000), limitedBy: "margin" });
  });

  it("keeps a bound an exact multiple of the step, and calls a tie risk", () => {
    expect(
      unitsByRisk({
        budget: d(3),
        riskOf: perUnit(d("0.001")),
        capital: d(3),
        marginOf: perUnit(d("0.001")),
        step: d(1000),
      }),
    ).toEqual({ units: d(3000), limitedBy: "risk" });
  });

  it("steps back when the rounded quotient lands on an integer the budget does not reach", () => {
    expect(
      unitsByRisk({
        budget: d("2.99999999999999999999999999"),
        riskOf: perUnit(d("0.001")),
        capital: d(1e9),
        marginOf: perUnit(d("0.000001")),
        step: d(1000),
      }),
    ).toEqual({ units: d(2000), limitedBy: "risk" });
  });

  it("takes a bound the true cost meets exactly, though the rounded per-unit cost overshoots it", () => {
    expect(
      unitsByRisk({
        budget: d(100),
        riskOf: perUnit(d("0.00001")),
        capital: d(1000),
        marginOf: (units) => units.times("0.5").div(36),
        step: d(1),
      }),
    ).toEqual({ units: d(72000), limitedBy: "margin" });
  });

  it("returns zero units when one step is over the budget", () => {
    expect(
      unitsByRisk({
        budget: d(1),
        riskOf: perUnit(d("0.003")),
        capital: d(10000),
        marginOf: perUnit(d("0.03")),
        step: d(1000),
      }).units,
    ).toEqual(d(0));
  });
});
