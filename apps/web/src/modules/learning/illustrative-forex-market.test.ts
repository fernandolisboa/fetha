import { describe, expect, it } from "vitest";

import { loadForexIllustrativeExamples } from "./illustrative-forex-market";

describe("loadForexIllustrativeExamples", () => {
  it("prices the lot sizes through the engine", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.eurusdStandard.lots).toBe("1.00");
    expect(forex.eurusdMini.lots).toBe("0.10");
    expect(forex.eurusdMicro.lots).toBe("0.01");
    expect(forex.eurusdStandard.pipValue).toEqual({ currency: "USD", minorUnits: 1000 });
  });

  it("converts a JPY-quoted pair's pip value through its own pair", () => {
    return loadForexIllustrativeExamples().then((forex) => {
      expect(forex.usdjpyStandard.pipSize).toBe("0.01");
      expect(forex.usdjpyStandard.pipValue).toEqual({ currency: "USD", minorUnits: 649 });
      expect(forex.usdjpyStandard.conversion).toEqual([
        { pair: "USDJPY", price: "154.010", inverted: true, stale: null },
      ]);
    });
  });

  it("converts a cross pair's pip value through a visible USD/JPY quote", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.eurjpyStandard.pipValue).toEqual({ currency: "USD", minorUnits: 649 });
    expect(forex.eurjpyStandard.conversion).toEqual([
      { pair: "USDJPY", price: "154.010", inverted: true, stale: null },
    ]);
  });

  it("defaults a major pair to 1:30 leverage and a non-major one to 1:20", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.eurusdStandard.margin.leverage).toBe("30.00");
    expect(forex.audusdStandard.margin.leverage).toBe("20.00");
  });

  it("rates EUR/USD and AUD/USD margin at their own default rate and required amount", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.eurusdStandard.margin.rate).toBe("0.033333");
    expect(forex.eurusdStandard.margin.required).toEqual({ currency: "USD", minorUnits: 366667 });
    expect(forex.eurusdStandard.pipSize).toBe("0.0001");
    expect(forex.audusdStandard.margin.rate).toBe("0.050000");
    expect(forex.audusdStandard.margin.required).toEqual({ currency: "USD", minorUnits: 330000 });
    expect(forex.audusdStandard.pipSize).toBe("0.0001");
  });

  it("prices the two-sided quote's own spread", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.eurusdSpread.entry).toBe("1.10000");
    expect(forex.eurusdSpread.spread).toEqual({
      pips: "1.0",
      source: "quote",
      cost: { currency: "USD", minorUnits: 1000 },
    });
  });

  it("prices the margin scenario's entry notional and margin before the weekend gap", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.marginScenarioAtEntry.notional).toEqual({
      currency: "USD",
      minorUnits: 2970000,
    });
    expect(forex.marginScenarioAtEntry.margin.required).toEqual({
      currency: "USD",
      minorUnits: 99000,
    });
  });

  it("wipes most of the margin scenario's small account on a 300-pip adverse move", async () => {
    const forex = await loadForexIllustrativeExamples();
    const operation = forex.marginScenario.operations[0];
    expect(operation?.pips).toBe("-300.0");
    expect(operation?.pricePnl).toEqual({ currency: "USD", minorUnits: -81000 });
    expect(forex.marginScenario.totals.equity).toEqual({ currency: "USD", minorUnits: 19000 });
    expect(forex.marginScenario.totals.marginLevel).toBe("0.197300");
    expect(forex.marginScenario.stopOutLevel).toBe("0.500000");
    expect(forex.marginScenario.stopOut).toBe(true);
  });

  it("books one night of swap on a Tuesday rollover and three on a Wednesday one", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.swapOneNightTuesday.operations[0]?.swap).toEqual({
      nights: 1,
      amount: { currency: "USD", minorUnits: -710 },
    });
    expect(forex.swapTripleWednesday.operations[0]?.swap).toEqual({
      nights: 3,
      amount: { currency: "USD", minorUnits: -2130 },
    });
    expect(forex.eurusdSwapOneNight.swapPerNight).toEqual({ currency: "USD", minorUnits: -710 });
  });

  it("sizes 32,000 units at 1% risk, a 30-pip stop and a 1-pip spread", async () => {
    const forex = await loadForexIllustrativeExamples();
    expect(forex.sizingByRisk.units).toBe(32000);
    expect(forex.sizingByRisk.lots).toBe("0.32");
    expect(forex.sizingByRisk.risk).toEqual({ currency: "USD", minorUnits: 9920 });
    expect(forex.sizingByRisk.spread).toEqual({
      pips: "1.0",
      source: "settings",
      cost: { currency: "USD", minorUnits: 320 },
    });
  });
});
