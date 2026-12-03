import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { forexCandle, forexQuote, forexView } from "../../test/forex-support";
import {
  conversionCandidates,
  conversionRatio,
  conversionSteps,
  findConversionRoute,
  referencedInstruments,
} from "./conversion";

const AT = "2024-07-02T12:00:00.000Z";
const last = (pair: string, price: string, asOf = "2024-07-02T10:00:00.000Z") =>
  forexQuote(pair, asOf, { last: price });
const ratio = (numerator: string | number, denominator: string | number) => ({
  numerator: new Decimal(numerator),
  denominator: new Decimal(denominator),
});
const own = { price: new Decimal("154.01"), pipSize: new Decimal("0.01"), stale: null };

describe("conversionCandidates (ADR-0088 section 5)", () => {
  it("lists the six candidates in route order, leaving out any that repeats a currency", () => {
    expect(conversionCandidates("EURGBP", "CAD")).toEqual([
      "GBPCAD",
      "CADGBP",
      "GBPUSD",
      "USDGBP",
      "USDCAD",
      "CADUSD",
    ]);
    expect(conversionCandidates("EURJPY", "USD")).toEqual(["JPYUSD", "USDJPY"]);
    expect(conversionCandidates("EURUSD", "GBP")).toEqual(["USDGBP", "GBPUSD"]);
  });

  it("needs no candidate when the quote currency is the account currency", () => {
    expect(conversionCandidates("EURUSD", "USD")).toEqual([]);
  });

  it("leaves out the reciprocal of the operation's own pair", () => {
    expect(conversionCandidates("USDJPY", "USD")).toEqual(["USDJPY"]);
    expect(conversionCandidates("USDJPY", "EUR")).toEqual([
      "JPYEUR",
      "EURJPY",
      "USDJPY",
      "USDEUR",
      "EURUSD",
    ]);
    expect(referencedInstruments(["USDJPY"], "USD")).toEqual(["USDJPY"]);
    expect(referencedInstruments(["GBPUSD"], "GBP")).toEqual(["GBPUSD"]);
  });

  it("references each pair and its candidates once, in order", () => {
    expect(referencedInstruments(["USDJPY", "EURJPY"], "USD")).toEqual([
      "USDJPY",
      "EURJPY",
      "JPYUSD",
    ]);
  });
});

describe("findConversionRoute and conversionRatio (ADR-0088 section 5)", () => {
  it("needs no step when the quote currency is the account currency", () => {
    const route = findConversionRoute(forexView(), "EURUSD", "USD", AT);
    expect(route).toEqual([]);
    expect(conversionRatio(route ?? [], new Decimal("1.1"))).toEqual(ratio(1, 1));
  });

  it("prefers QUOTE+ACCOUNT to ACCOUNT+QUOTE", () => {
    const view = forexView({ quotes: [last("JPYUSD", "0.0065"), last("USDJPY", "154.01")] });
    const route = findConversionRoute(view, "EURJPY", "USD", AT);
    expect(route?.map((s) => [s.pair, s.inverted])).toEqual([["JPYUSD", false]]);
    expect(conversionRatio(route ?? [], new Decimal(1))).toEqual(ratio("0.0065", 1));
  });

  it("inverts ACCOUNT+QUOTE", () => {
    const view = forexView({ quotes: [last("USDJPY", "154.01")] });
    const route = findConversionRoute(view, "EURJPY", "USD", AT) ?? [];
    expect(conversionRatio(route, new Decimal(1))).toEqual(ratio(1, "154.01"));
    expect(conversionSteps(route, own, AT)).toEqual([
      { pair: "USDJPY", price: "154.010", inverted: true, stale: null },
    ]);
  });

  it("goes through the dollar, each leg direct or inverted", () => {
    const view = forexView({ quotes: [last("GBPUSD", "1.25"), last("CADUSD", "0.8")] });
    const route = findConversionRoute(view, "EURGBP", "CAD", AT) ?? [];
    expect(route.map((s) => [s.pair, s.inverted])).toEqual([
      ["GBPUSD", false],
      ["CADUSD", true],
    ]);
    expect(conversionRatio(route, new Decimal(1))).toEqual(ratio("1.25", "0.8"));
  });

  it("takes the first route that has any reading, stale or not, and flags the stale step", () => {
    const view = forexView({
      candles: [forexCandle("JPYUSD", "2024-06-27", "2024-06-27T21:00:00.000Z", "0.0062")],
      quotes: [last("USDJPY", "154.01")],
    });
    const route = findConversionRoute(view, "EURJPY", "USD", AT) ?? [];
    expect(conversionSteps(route, own, AT)).toEqual([
      { pair: "JPYUSD", price: "0.00620", inverted: false, stale: { session: "2024-06-27" } },
    ]);
  });

  it("uses the scenario price for the operation's own pair, with or without a reading", () => {
    const route = findConversionRoute(forexView(), "USDJPY", "USD", AT) ?? [];
    expect(route).toEqual([{ pair: "USDJPY", inverted: true, reading: "own" }]);
    expect(conversionRatio(route, new Decimal("150"))).toEqual(ratio(1, 150));
    expect(conversionSteps(route, { ...own, stale: { session: "2024-07-01" } }, AT)).toEqual([
      { pair: "USDJPY", price: "154.010", inverted: true, stale: { session: "2024-07-01" } },
    ]);
  });

  it("lets the own pair serve its leg before its reciprocal is looked at", () => {
    const view = forexView({ quotes: [last("JPYUSD", "0.0064")] });
    expect(findConversionRoute(view, "USDJPY", "USD", AT)).toEqual([
      { pair: "USDJPY", inverted: true, reading: "own" },
    ]);
  });

  it("lets the own pair serve a leg through the dollar, ignoring its reciprocal", () => {
    const view = forexView({
      quotes: [last("JPYUSD", "0.0064"), last("EURUSD", "1.08")],
    });
    const route = findConversionRoute(view, "USDJPY", "EUR", AT) ?? [];
    expect(route.map((s) => [s.pair, s.inverted, s.reading === "own"])).toEqual([
      ["USDJPY", true, true],
      ["EURUSD", true, false],
    ]);
    expect(conversionRatio(route, new Decimal("160"))).toEqual(ratio(1, "172.8"));
  });

  it("is null when no route has a reading", () => {
    const view = forexView({ quotes: [last("GBPUSD", "1.25")] });
    expect(findConversionRoute(view, "EURGBP", "CAD", AT)).toBeNull();
    expect(findConversionRoute(forexView(), "EURJPY", "USD", AT)).toBeNull();
  });
});
