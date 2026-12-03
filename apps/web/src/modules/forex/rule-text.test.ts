import { describe, expect, it } from "vitest";
import type { ForexStrategyDefinition } from "@fetha/contracts";

import { forexRulesText } from "./rule-text";
import { forexStrategyById } from "./strategy-catalog";

function definitionOf(id: string): ForexStrategyDefinition {
  const entry = forexStrategyById(id);
  if (!entry) throw new Error(`no catalog entry ${id}`);
  return entry.definition;
}

describe("forexRulesText", () => {
  it("renders each side's entry, its exits in their order and the sizing (trend)", () => {
    const text = forexRulesText(definitionOf("fx-trend-sma-50-200"));
    expect(text.sides.map((side) => side.side)).toEqual(["long", "short"]);
    expect(text.sides[0]?.entry).toEqual([
      { text: "Média de 50 candles > Média de 200 candles", depth: 0 },
    ]);
    expect(text.sides[1]?.entry).toEqual([
      { text: "Média de 50 candles < Média de 200 candles", depth: 0 },
    ]);
    expect(text.sides[0]?.exits.map((exit) => exit.text)).toEqual([
      "Sinal contrário: aparece a entrada do outro lado",
      "Stop a 2 × ATR 20 da entrada",
    ]);
    expect(text.sizing).toBe(
      "Arrisca 2% do capital por operação, ou o risco que você definir na conta de estudo",
    );
  });

  it("renders a condition exit with its own lines (Donchian)", () => {
    const text = forexRulesText(definitionOf("fx-donchian-20-10"));
    const exits = text.sides[0]?.exits ?? [];
    expect(exits.map((exit) => exit.text)).toEqual([
      "Sinal contrário: aparece a entrada do outro lado",
      "Fecha quando:",
      "Stop a 2 × ATR 20 da entrada",
    ]);
    expect(exits[1]?.lines).toEqual([
      { text: "Fechamento < Mínima do canal de Donchian (10 candles)", depth: 0 },
    ]);
  });

  it("renders an all-of entry and an indicator target (mean reversion)", () => {
    const text = forexRulesText(definitionOf("fx-bollinger-rsi-revert"));
    expect(text.sides[0]?.entry).toEqual([
      { text: "Mínima ≤ Banda de Bollinger inferior (20 candles, 2 desvios)", depth: 0 },
      { text: "Fechamento ≥ Banda de Bollinger inferior (20 candles, 2 desvios)", depth: 0 },
      { text: "RSI 14 < 30", depth: 0 },
      { text: "ADX 14 < 20", depth: 0 },
    ]);
    expect(text.sides[0]?.exits.map((exit) => exit.text)).toEqual([
      "Alvo na Média de 20 candles, lida no candle do sinal",
      "Stop a 2 × ATR 20 da entrada",
    ]);
  });

  it("renders pips levels, a time exit and a one-sided strategy", () => {
    const text = forexRulesText({
      instrument: "fx_pair",
      name: "Teste",
      timeframe: "60m",
      short: {
        entry: {
          kind: "not",
          condition: {
            kind: "compare",
            left: { kind: "price", field: "close" },
            comparator: ">",
            right: { kind: "constant", value: "1.1" as never },
          },
        },
        exit: [
          { kind: "target", level: { kind: "pips", pips: "30" as never } },
          { kind: "time", bars: 1 },
          { kind: "stop", level: { kind: "pips", pips: "12.5" as never } },
        ],
      },
      sizing: { kind: "fixed_risk", fraction: "0.005" as never },
    });
    expect(text.sides.map((side) => side.side)).toEqual(["short"]);
    expect(text.sides[0]?.entry).toEqual([
      { text: "não", depth: 0 },
      { text: "Fechamento > 1,1", depth: 1 },
    ]);
    expect(text.sides[0]?.exits.map((exit) => exit.text)).toEqual([
      "Alvo a 30,0 pips da entrada",
      "Sai depois de 1 candle",
      "Stop a 12,5 pips da entrada",
    ]);
    expect(text.sizing).toBe(
      "Arrisca 0,5% do capital por operação, ou o risco que você definir na conta de estudo",
    );
  });
});
