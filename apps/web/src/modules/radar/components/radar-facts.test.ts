import { describe, expect, it } from "vitest";
import { decimalStringSchema, type Operand } from "@fetha/contracts";

import type { RadarFacts } from "../match";
import { indicatorName, observeOperand } from "./radar-facts";

const decimal = (value: string) => decimalStringSchema.parse(value);

const facts: RadarFacts = {
  close: decimal("45.70"),
  indicators: [
    { indicator: { kind: "rsi", length: 14 }, value: decimal("45.7") },
    { indicator: { kind: "sma", length: 50 }, value: decimal("40") },
    { indicator: { kind: "adx", length: 14 }, value: decimal("27.123456") },
    { indicator: { kind: "donchian_high", length: 20 }, value: decimal("46.80") },
    {
      indicator: { kind: "bollinger_lower", length: 20, deviations: decimal("2.0") },
      value: decimal("41.256"),
    },
  ],
};

describe("observeOperand", () => {
  it("reads the close for a price operand", () => {
    const operand: Operand = { kind: "price", field: "close" };
    expect(observeOperand(operand, facts)).toBe("R$ 45,70");
  });

  it("reads the matching indicator's own value for an indicator operand", () => {
    const operand: Operand = { kind: "indicator", indicator: { kind: "rsi", length: 14 } };
    expect(observeOperand(operand, facts)).toBe("45,7");
  });

  it("gives nothing for an indicator the facts never recorded", () => {
    const operand: Operand = { kind: "indicator", indicator: { kind: "ema", length: 9 } };
    expect(observeOperand(operand, facts)).toBeNull();
  });

  it("gives nothing for a constant operand", () => {
    const operand: Operand = { kind: "constant", value: decimal("70") };
    expect(observeOperand(operand, facts)).toBeNull();
  });
});

describe("observeOperand on the channel and trend indicators", () => {
  it("reads a price-unit channel as money and adx as a one-decimal reading", () => {
    expect(
      observeOperand(
        { kind: "indicator", indicator: { kind: "donchian_high", length: 20 } },
        facts,
      ),
    ).toBe("R$ 46,80");
    expect(
      observeOperand(
        {
          kind: "indicator",
          indicator: { kind: "bollinger_lower", length: 20, deviations: decimal("2") },
        },
        facts,
      ),
    ).toBe("R$ 41,26");
    expect(
      observeOperand({ kind: "indicator", indicator: { kind: "adx", length: 14 } }, facts),
    ).toBe("27,1");
  });
});

describe("indicatorName", () => {
  it("names the new kinds in Portuguese, deviations with a decimal comma", () => {
    expect(indicatorName({ kind: "donchian_low", length: 20 })).toBe(
      "Canal de Donchian (mínima de 20 sessões)",
    );
    expect(indicatorName({ kind: "adx", length: 14 })).toBe("ADX 14");
    expect(
      indicatorName({ kind: "bollinger_upper", length: 20, deviations: decimal("2.50") }),
    ).toBe("Banda de Bollinger superior (20 sessões, 2,5 desvios)");
    expect(indicatorName({ kind: "bollinger_lower", length: 20, deviations: decimal("2") })).toBe(
      "Banda de Bollinger inferior (20 sessões, 2 desvios)",
    );
  });
});
