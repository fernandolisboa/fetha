import { describe, expect, it } from "vitest";
import { decimalStringSchema } from "@fetha/contracts";

import {
  deltaSentence,
  gammaSentence,
  moneynessSentence,
  thetaSentence,
  vegaSentence,
  volatilitySentence,
} from "./option-series-sentences";

const decimal = (value: string) => decimalStringSchema.parse(value);
const petr = { underlying: "PETR4", priceFactor: decimal("1") };
const ibov = { underlying: "IBOV11", priceFactor: decimal("100") };
// formatBRL separates the symbol with a no-break space.
const plain = (text: string) => text.replaceAll("\u00a0", " ");

describe("option series sentences", () => {
  it("says a call gains and a put loses when the underlying rises", () => {
    expect(plain(deltaSentence(decimal("0.5312"), petr))).toBe(
      "Se PETR4 subir R$ 1,00, esta opção tende a ganhar perto de R$ 0,53.",
    );
    expect(plain(deltaSentence(decimal("-0.4700"), petr))).toBe(
      "Se PETR4 subir R$ 1,00, esta opção tende a perder perto de R$ 0,47.",
    );
    expect(plain(deltaSentence(decimal("0.001000"), petr))).toBe(
      "Se PETR4 subir R$ 1,00, o preço desta opção quase não muda.",
    );
  });

  it("speaks of points for an index, with the premium still in reais", () => {
    expect(plain(deltaSentence(decimal("0.5312"), ibov))).toBe(
      "Se IBOV11 subir 100 pontos, esta opção tende a ganhar perto de R$ 0,53.",
    );
  });

  it("says a rise makes a call react more and a put react less", () => {
    expect(plain(gammaSentence(decimal("0.0800"), "call", petr))).toContain("reagir mais");
    expect(plain(gammaSentence(decimal("0.0800"), "put", petr))).toContain("reagir menos");
    expect(plain(gammaSentence(decimal("0.000100"), "put", petr))).toContain("quase não muda");
  });

  it("reads theta by its sign", () => {
    expect(plain(thetaSentence(decimal("-0.0312")))).toBe(
      "Cada pregão que passa tira perto de R$ 0,03 do preço, se o resto não mudar.",
    );
    expect(plain(thetaSentence(decimal("0.0212")))).toContain("soma perto de R$ 0,02");
    expect(plain(thetaSentence(decimal("-0.0001")))).toBe(
      "Um pregão a mais quase não muda o preço, se o resto não mudar.",
    );
  });

  it("states vega per point from the current volatility", () => {
    expect(plain(vegaSentence(decimal("0.0480"), decimal("0.2750")))).toBe(
      "Se a volatilidade implícita for de 27,5% para 28,5%, o preço sobe perto de R$ 0,05.",
    );
    expect(plain(vegaSentence(decimal("0.0001"), decimal("0.2750")))).toContain("quase não muda");
  });

  it("states the volatility the price assumes", () => {
    expect(volatilitySentence(decimal("0.2754"), "PETR4")).toBe(
      "O preço desta opção supõe que PETR4 vai oscilar perto de 27,54% em um ano.",
    );
  });

  it("places the close against the strike", () => {
    const base = { underlying: "PETR4", close: decimal("41.63"), strike: decimal("40.94") };
    expect(plain(moneynessSentence({ ...base, status: "in", distance: decimal("-0.0166") }))).toBe(
      "PETR4 fechou a R$ 41,63, acima do strike de R$ 40,94: se vencesse nesse fechamento, a opção valeria a diferença.",
    );
    expect(
      plain(moneynessSentence({ ...base, status: "out", distance: decimal("0.05") })),
    ).toContain("abaixo do strike de R$ 40,94: se vencesse nesse fechamento, a opção não valeria");
    expect(plain(moneynessSentence({ ...base, status: "at", distance: decimal("0") }))).toBe(
      "O strike de R$ 40,94 está a menos de 1% do fechamento de PETR4, R$ 41,63.",
    );
  });
});
