import { decimalStringSchema, tickerSchema } from "@fetha/contracts";
import { relativeStrengthExclusions } from "@fetha/engine";
import { describe, expect, it } from "vitest";

import { readingFixture } from "./reading.fixtures";
import {
  howSentences,
  rankingHeader,
  recordSentences,
  signedReturnText,
  standingSentences,
} from "./sentences";
import { standingOf, type Standing } from "./standing";

// What a chat fact holds.
const MAX_FACT_TEXT = 200;
const ticker = tickerSchema.parse("PETR4");
const decimal = (value: string) => decimalStringSchema.parse(value);
const ranked = (standing: Partial<Extract<Standing, { kind: "ranked" }>> = {}): Standing => {
  const base = standingOf(readingFixture(), tickerSchema.parse("FTAA3"));
  if (base.kind !== "ranked") throw new Error("fixture is not ranked");
  return { ...base, ticker, ...standing };
};

describe("signedReturnText", () => {
  it.each([
    ["0.342000", "+34,2%"],
    ["-0.050000", "−5,0%"],
    ["0.000400", "0,0%"],
    ["-0.000400", "0,0%"],
    ["12.000000", "+1.200,0%"],
  ])("writes %s as %s", (fraction, text) => {
    expect(signedReturnText(decimal(fraction))).toBe(text);
  });
});

describe("standingSentences", () => {
  it("says what a stock did, where it ranks and what the middle one did", () => {
    expect(
      standingSentences(
        ranked({ momentum: decimal("0.342000"), rank: 12, count: 96, median: decimal("0.081000") }),
      ),
    ).toEqual([
      "PETR4 subiu 34,2% entre 05/01/2025 e 05/12/2025.",
      "Está em 12º lugar entre 96 ações, no terço das mais fortes.",
      "A ação do meio da lista subiu 8,1% no mesmo período.",
    ]);
  });

  it("writes a fall and an unchanged price", () => {
    const [own, place, median] = standingSentences(
      ranked({ momentum: decimal("-0.100000"), group: "weakest", median: decimal("0.000000") }),
    );
    expect(own).toContain("caiu 10,0%");
    expect(place).toContain("no terço das mais fracas");
    expect(median).toBe("A ação do meio da lista ficou no mesmo preço no mesmo período.");

    const [still, middle, fell] = standingSentences(
      ranked({ momentum: decimal("0.000000"), group: "middle", median: decimal("-0.020000") }),
    );
    expect(still).toContain("ficou no mesmo preço entre");
    expect(middle).toContain("no terço do meio");
    expect(fell).toContain("caiu 2,0%");
  });

  it("names the compared sibling, the missing company and the missing history", () => {
    expect(
      standingSentences({ kind: "sibling", ticker, compared: tickerSchema.parse("PETR3") }),
    ).toEqual(["O Fetha compara uma ação por empresa. Aqui, a comparada é PETR3."]);
    expect(standingSentences({ kind: "not_compared", ticker })[0]).toContain(
      "PETR4 não está entre elas",
    );
    expect(standingSentences({ kind: "not_enough_history", ticker })[0]).toContain("12 meses");
  });

  it.each(relativeStrengthExclusions)("gives one sentence for %s", (reason) => {
    const sentences = standingSentences({ kind: "excluded", ticker, reason });

    expect(sentences).toHaveLength(1);
    expect(sentences[0]).toMatch(/^PETR4 está fora da ordem: .+\.$/);
    expect(sentences[0]?.length).toBeLessThanOrEqual(MAX_FACT_TEXT);
  });
});

describe("recordSentences", () => {
  it("quotes the record, with the weakest third's share for a stock in it", () => {
    const [groups, one, failure, recent] = recordSentences("weakest");

    expect(groups).toContain("0,37 ponto percentual a mais");
    expect(groups).toContain("0,47 ponto a menos");
    expect(one).toContain("das mais fracas ficou na metade que mais rendeu no mês seguinte em 47%");
    expect(failure).toContain("em 2009 e em 2016");
    expect(recent).toContain("Só de 2017 para cá");
  });

  it.each(["strongest", "middle", null] as const)(
    "speaks of the strongest third for %s",
    (group) => {
      expect(recordSentences(group)[1]).toContain(
        "das mais fortes ficou na metade que mais rendeu no mês seguinte em 51%",
      );
    },
  );

  it("never advises, forecasts or outgrows a fact", () => {
    for (const sentence of [...recordSentences("weakest"), ...recordSentences(null)]) {
      expect(sentence).not.toMatch(/compre|venda|deve subir|recomenda/i);
      expect(sentence.length).toBeLessThanOrEqual(MAX_FACT_TEXT);
    }
  });
});

describe("how it is calculated and the header", () => {
  it("takes its numbers from the engine's thresholds", () => {
    const text = howSentences().join(" ");

    for (const part of ["252 pregões", "21 pregões", "100 empresas", "dividendos não entram"]) {
      expect(text).toContain(part);
    }
  });

  it("dates the ranking and counts the stocks ranked", () => {
    expect(rankingHeader(readingFixture())).toBe("Fechamento de 22/12/2026 · 30 ações comparadas");
  });
});
